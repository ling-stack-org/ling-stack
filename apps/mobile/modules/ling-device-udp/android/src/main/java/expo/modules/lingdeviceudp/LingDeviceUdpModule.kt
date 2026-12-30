package expo.modules.lingdeviceudp

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetSocketAddress
import java.net.SocketException
import java.net.SocketTimeoutException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Native UDP transport for phone-owned device protocols. Protocol codecs,
 * target binding and task journals remain in the shared Ling runtime.
 */
class LingDeviceUdpModule : Module() {
  private val connections = ConcurrentHashMap<String, DeviceUdpConnection>()

  override fun definition() = ModuleDefinition {
    Name("LingDeviceUdp")

    AsyncFunction("open") { host: String, port: Int, timeoutMs: Int ->
      openConnection(host, port, timeoutMs, null)
    }

    // A wired handle is bound to the one active Ethernet network. It never falls
    // back to the default (Wi-Fi or VPN) route when the wired network disappears.
    AsyncFunction("openWired") { host: String, port: Int, timeoutMs: Int ->
      openConnection(host, port, timeoutMs, selectWiredNetwork())
    }

    AsyncFunction("request") { handle: String, payloadBase64: String, timeoutMs: Int ->
      val timeout = validateTimeout(timeoutMs)
      val connection = connections[handle] ?: throw IllegalStateException("udp_handle_not_found")
      val payload = decodePayload(payloadBase64)
      connection.exchange(payload, timeout)
    }

    AsyncFunction("close") { handle: String ->
      val connection = connections.remove(handle) ?: throw IllegalStateException("udp_handle_not_found")
      connection.close()
    }

    OnDestroy {
      connections.values.forEach { it.close() }
      connections.clear()
    }
  }

  private fun openConnection(host: String, port: Int, timeoutMs: Int, wiredNetwork: Network?): String {
    validateEndpoint(host, port)
    val timeout = validateTimeout(timeoutMs)
    if (connections.size >= MAX_CONNECTIONS) throw IllegalStateException("udp_connection_limit")
    val socket = DatagramSocket()
    val context = appContext.reactContext
    val connectivity = if (wiredNetwork != null) {
      requireNotNull(context) { "udp_context_unavailable" }
        .getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    } else null
    val connection = DeviceUdpConnection(socket, wiredNetwork, connectivity)
    return try {
      if (wiredNetwork != null) {
        requireWiredNetworkAvailable(connectivity!!, wiredNetwork)
        wiredNetwork.bindSocket(socket)
        val address = wiredNetwork.getAllByName(host).firstOrNull()
          ?: throw java.net.UnknownHostException(host)
        socket.connect(InetSocketAddress(address, port))
      } else {
        socket.connect(InetSocketAddress(host, port))
      }
      socket.soTimeout = timeout
      connection.startWiredWatch()
      val handle = UUID.randomUUID().toString()
      connections[handle] = connection
      handle
    } catch (error: Throwable) {
      connection.close()
      throw IllegalStateException("udp_open_failed", error)
    }
  }

  private fun selectWiredNetwork(): Network {
    val context = requireNotNull(appContext.reactContext) { "udp_context_unavailable" }
    val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val networks = connectivity.allNetworks.filter { network ->
      val capabilities = connectivity.getNetworkCapabilities(network) ?: return@filter false
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) &&
        !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }
    if (networks.size != 1) {
      throw IllegalStateException(if (networks.isEmpty()) "wired_network_unavailable" else "wired_network_ambiguous")
    }
    requireWiredNetworkAvailable(connectivity, networks.single())
    return networks.single()
  }

  private fun requireWiredNetworkAvailable(connectivity: ConnectivityManager, network: Network) {
    val capabilities = connectivity.getNetworkCapabilities(network)
    check(capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) &&
      !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) { "wired_network_lost" }
  }

  private fun validateEndpoint(host: String, port: Int) {
    require(host.isNotBlank() && host.length <= MAX_HOST_LENGTH && host.none { it.isWhitespace() }) { "invalid_udp_host" }
    require(port in 1..65535) { "invalid_udp_port" }
  }

  private fun validateTimeout(timeoutMs: Int): Int {
    require(timeoutMs in MIN_TIMEOUT_MS..MAX_TIMEOUT_MS) { "invalid_udp_timeout" }
    return timeoutMs
  }

  private fun decodePayload(value: String): ByteArray {
    require(value.isNotEmpty() && value.length <= MAX_BASE64_PAYLOAD_LENGTH && BASE64_PATTERN.matches(value)) { "invalid_udp_payload" }
    val decoded = try { Base64.decode(value, Base64.DEFAULT) } catch (error: IllegalArgumentException) {
      throw IllegalArgumentException("invalid_udp_payload", error)
    }
    require(decoded.isNotEmpty() && decoded.size <= MAX_REQUEST_BYTES) { "invalid_udp_payload_size" }
    require(Base64.encodeToString(decoded, Base64.NO_WRAP) == value) { "noncanonical_udp_payload" }
    return decoded
  }

  private companion object {
    const val MAX_CONNECTIONS = 64
    const val MAX_HOST_LENGTH = 255
    const val MIN_TIMEOUT_MS = 1
    const val MAX_TIMEOUT_MS = 120_000
    const val MAX_REQUEST_BYTES = 64 * 1024
    const val MAX_RESPONSE_BYTES = 1024 * 1024
    const val MAX_BASE64_PAYLOAD_LENGTH = ((MAX_REQUEST_BYTES + 2) / 3) * 4
    val BASE64_PATTERN = Regex("^[A-Za-z0-9+/]+={0,2}$")
  }

  private class DeviceUdpConnection(
    private val socket: DatagramSocket,
    private val wiredNetwork: Network?,
    private val connectivity: ConnectivityManager?,
  ) {
    private val exchangeLock = Any()
    private val wiredInvalid = AtomicBoolean(false)
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    fun startWiredWatch() {
      val network = wiredNetwork ?: return
      val manager = connectivity ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        val callback = object : ConnectivityManager.NetworkCallback() {
          override fun onLost(lost: Network) {
            if (lost == network) wiredInvalid.set(true)
          }
        }
        manager.registerNetworkCallback(
          NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_ETHERNET).build(),
          callback,
        )
        networkCallback = callback
      }
    }

    fun exchange(payload: ByteArray, timeoutMs: Int): String = synchronized(exchangeLock) {
      if (socket.isClosed || !socket.isConnected) throw IllegalStateException("udp_connection_closed")
      if (wiredNetwork != null && (wiredInvalid.get() || !isWiredNetworkAvailable())) {
        wiredInvalid.set(true)
        throw IllegalStateException("wired_network_lost")
      }
      try {
        socket.soTimeout = timeoutMs
        socket.send(DatagramPacket(payload, payload.size))
        val buffer = ByteArray(MAX_RESPONSE_BYTES)
        val response = DatagramPacket(buffer, buffer.size)
        socket.receive(response)
        Base64.encodeToString(response.data.copyOf(response.length), Base64.NO_WRAP)
      } catch (error: SocketTimeoutException) {
        throw IllegalStateException("udp_response_timeout", error)
      } catch (error: SocketException) {
        throw IllegalStateException("udp_socket_failed", error)
      } catch (error: IOException) {
        throw IllegalStateException("udp_exchange_failed", error)
      }
    }

    private fun isWiredNetworkAvailable(): Boolean {
      val network = wiredNetwork ?: return true
      val manager = connectivity ?: return false
      val capabilities = manager.getNetworkCapabilities(network) ?: return false
      return capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) &&
        !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }

    fun close() {
      networkCallback?.let { callback ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
          try { connectivity?.unregisterNetworkCallback(callback) } catch (_: IllegalArgumentException) { }
        }
      }
      networkCallback = null
      socket.close()
    }
  }
}
