package expo.modules.lingdevicetcp

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketException
import java.net.SocketTimeoutException
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Native TCP transport for phone-owned device protocols.
 *
 * The module intentionally exposes raw bytes and connection handles only. Protocol
 * codecs, target binding and task journals remain in the shared Ling runtime.
 */
class LingDeviceTcpModule : Module() {
  private val connections = ConcurrentHashMap<String, DeviceTcpConnection>()

  override fun definition() = ModuleDefinition {
    Name("LingDeviceTcp")

    AsyncFunction("open") { host: String, port: Int, timeoutMs: Int ->
      openConnection(host, port, timeoutMs, null, null)
    }

    // A wired handle is bound to the one active Ethernet network. It never falls
    // back to the default (Wi-Fi or VPN) route when the wired network disappears.
    AsyncFunction("openWired") { host: String, port: Int, timeoutMs: Int ->
      openConnection(host, port, timeoutMs, selectWiredNetwork(), null)
    }

    AsyncFunction("openTls") { host: String, port: Int, timeoutMs: Int, certificateSha256: String ->
      openConnection(host, port, timeoutMs, null, validateCertificatePin(certificateSha256))
    }

    AsyncFunction("openWiredTls") { host: String, port: Int, timeoutMs: Int, certificateSha256: String ->
      openConnection(host, port, timeoutMs, selectWiredNetwork(), validateCertificatePin(certificateSha256))
    }

    AsyncFunction("request") { handle: String, payloadBase64: String, timeoutMs: Int, framingValue: String? ->
      val timeout = validateTimeout(timeoutMs)
      val framing = validateFraming(framingValue)
      val connection = connections[handle] ?: throw IllegalStateException("tcp_handle_not_found")
      val payload = decodePayload(payloadBase64)
      Base64.encodeToString(connection.exchange(payload, timeout, framing), Base64.NO_WRAP)
    }

    AsyncFunction("close") { handle: String ->
      val connection = connections.remove(handle) ?: throw IllegalStateException("tcp_handle_not_found")
      connection.close()
    }

    OnDestroy {
      connections.values.forEach { it.close() }
      connections.clear()
    }
  }

  private fun openConnection(host: String, port: Int, timeoutMs: Int, wiredNetwork: Network?, certificateSha256: String?): String {
    validateEndpoint(host, port)
    val timeout = validateTimeout(timeoutMs)
    if (connections.size >= MAX_CONNECTIONS) throw IllegalStateException("tcp_connection_limit")
    val socket = createSocket(host, certificateSha256)
    val context = appContext.reactContext
    val connectivity = if (wiredNetwork != null) {
      requireNotNull(context) { "tcp_context_unavailable" }
        .getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    } else null
    val connection = DeviceTcpConnection(socket, wiredNetwork, connectivity)
    return try {
      socket.tcpNoDelay = true
      socket.keepAlive = true
      if (wiredNetwork != null) {
        requireWiredNetworkAvailable(connectivity!!, wiredNetwork)
        wiredNetwork.bindSocket(socket)
        val address = wiredNetwork.getAllByName(host).firstOrNull()
          ?: throw java.net.UnknownHostException(host)
        socket.connect(InetSocketAddress(address, port), timeout)
      } else {
        socket.connect(InetSocketAddress(host, port), timeout)
      }
      if (socket is SSLSocket) {
        socket.soTimeout = timeout
        socket.startHandshake()
        verifyCertificatePin(socket, host, certificateSha256!!)
      }
      socket.soTimeout = timeout
      connection.startWiredWatch()
      val handle = UUID.randomUUID().toString()
      connections[handle] = connection
      handle
    } catch (error: Throwable) {
      connection.close()
      if (error is IllegalStateException && error.message == "tcp_connection_limit") throw error
      throw IllegalStateException("tcp_open_failed", error)
    }
  }

  private fun createSocket(_host: String, certificateSha256: String?): Socket {
    if (certificateSha256 == null) return Socket()
    val socket = SSLContext.getDefault().socketFactory.createSocket() as SSLSocket
    socket.sslParameters = socket.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
    return socket
  }

  private fun verifyCertificatePin(socket: SSLSocket, host: String, certificateSha256: String) {
    val session = socket.session
    check(HttpsURLConnection.getDefaultHostnameVerifier().verify(host, session)) {
      "tls_hostname_verification_failed"
    }
    val matched = session.peerCertificates.any { certificate ->
      val digest = MessageDigest.getInstance("SHA-256").digest(certificate.encoded)
      digest.toHex() == certificateSha256
    }
    check(matched) { "tls_certificate_pin_mismatch" }
  }

  private fun validateCertificatePin(value: String): String {
    require(value.matches(Regex("[0-9a-f]{64}"))) { "invalid_tls_certificate_pin" }
    return value
  }

  private fun selectWiredNetwork(): Network {
    val context = requireNotNull(appContext.reactContext) { "tcp_context_unavailable" }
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
    require(host.isNotBlank() && host.length <= MAX_HOST_LENGTH && host.none { it.isWhitespace() }) {
      "invalid_tcp_host"
    }
    require(port in 1..65535) { "invalid_tcp_port" }
  }

  private fun validateTimeout(timeoutMs: Int): Int {
    require(timeoutMs in MIN_TIMEOUT_MS..MAX_TIMEOUT_MS) { "invalid_tcp_timeout" }
    return timeoutMs
  }

  private fun validateFraming(value: String?): ResponseFraming = when (value ?: ResponseFraming.MODBUS_TCP.wireValue) {
    ResponseFraming.MODBUS_TCP.wireValue -> ResponseFraming.MODBUS_TCP
    ResponseFraming.IDLE.wireValue -> ResponseFraming.IDLE
    else -> throw IllegalArgumentException("invalid_tcp_framing")
  }

  private fun decodePayload(value: String): ByteArray {
    require(value.isNotEmpty() && value.length <= MAX_BASE64_PAYLOAD_LENGTH && BASE64_PATTERN.matches(value)) {
      "invalid_tcp_payload"
    }
    val decoded = try {
      Base64.decode(value, Base64.DEFAULT)
    } catch (error: IllegalArgumentException) {
      throw IllegalArgumentException("invalid_tcp_payload", error)
    }
    require(decoded.isNotEmpty() && decoded.size <= MAX_REQUEST_BYTES) { "invalid_tcp_payload_size" }
    val canonical = Base64.encodeToString(decoded, Base64.NO_WRAP)
    require(canonical == value) { "noncanonical_tcp_payload" }
    return decoded
  }

  private companion object {
    const val MAX_CONNECTIONS = 64
    const val MAX_HOST_LENGTH = 255
    const val MIN_TIMEOUT_MS = 1
    const val MAX_TIMEOUT_MS = 120_000
    const val MAX_REQUEST_BYTES = 64 * 1024
    const val MAX_RESPONSE_BYTES = 1024 * 1024
    const val MAX_MODBUS_FRAME_BYTES = 260
    const val MAX_BASE64_PAYLOAD_LENGTH = ((MAX_REQUEST_BYTES + 2) / 3) * 4
    const val RESPONSE_IDLE_TIMEOUT_MS = 100
    val BASE64_PATTERN = Regex("^[A-Za-z0-9+/]+={0,2}$")
  }

  private fun ByteArray.toHex(): String = joinToString("") { byte -> "%02x".format(byte) }

  internal enum class ResponseFraming(val wireValue: String) {
    MODBUS_TCP("modbus_tcp"),
    IDLE("idle"),
  }

  internal class DeviceTcpConnection(
    private val socket: Socket,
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

    fun exchange(payload: ByteArray, timeoutMs: Int, framing: ResponseFraming): ByteArray = synchronized(exchangeLock) {
      if (socket.isClosed || !socket.isConnected) throw IllegalStateException("tcp_connection_closed")
      if (wiredNetwork != null && (wiredInvalid.get() || !isWiredNetworkAvailable())) {
        wiredInvalid.set(true)
        close()
        throw IllegalStateException("wired_network_lost")
      }
      try {
        val output = socket.getOutputStream()
        output.write(payload)
        output.flush()
        readResponse(timeoutMs, framing)
      } catch (error: IOException) {
        // A delayed reply must not be consumed by another request on this handle.
        close()
        val code = when (error) {
          is SocketTimeoutException -> "tcp_response_timeout"
          is SocketException -> "tcp_socket_failed"
          else -> "tcp_exchange_failed"
        }
        throw IllegalStateException(code, error)
      }
    }

    private fun readResponse(timeoutMs: Int, framing: ResponseFraming): ByteArray {
      val input = socket.getInputStream()
      val response = ByteArrayOutputStream()
      val buffer = ByteArray(8 * 1024)
      val deadline = System.nanoTime() + timeoutMs * 1_000_000L
      while (true) {
        val remainingNanos = deadline - System.nanoTime()
        if (remainingNanos <= 0L) throw SocketTimeoutException("tcp_response_timeout")
        val remainingMs = ((remainingNanos + 999_999L) / 1_000_000L).toInt()
        val waitForIdle = framing == ResponseFraming.IDLE && response.size() > 0 && remainingMs > RESPONSE_IDLE_TIMEOUT_MS
        socket.soTimeout = if (waitForIdle) RESPONSE_IDLE_TIMEOUT_MS else remainingMs
        val read = try {
          input.read(buffer)
        } catch (error: SocketTimeoutException) {
          if (!waitForIdle) throw error
          return response.toByteArray()
        }
        if (deadline - System.nanoTime() <= 0L) throw SocketTimeoutException("tcp_response_timeout")
        if (read < 0) {
          if (response.size() == 0) throw IOException("tcp_peer_closed_without_response")
          if (framing == ResponseFraming.MODBUS_TCP) throw IOException("tcp_truncated_modbus_frame")
          close()
          return response.toByteArray()
        }
        if (read == 0) continue
        if (response.size() + read > MAX_RESPONSE_BYTES) throw IOException("tcp_response_too_large")
        response.write(buffer, 0, read)
        if (framing == ResponseFraming.MODBUS_TCP && response.size() >= 6) {
          val bytes = response.toByteArray()
          val expectedLength = modbusFrameLength(bytes)
          if (bytes.size > expectedLength) throw IOException("tcp_invalid_modbus_frame")
          if (bytes.size == expectedLength) return bytes
        }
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
      try {
        socket.close()
      } catch (_: IOException) {
        // Closing an already broken socket is terminal and does not need retry.
      }
    }

    private fun modbusFrameLength(bytes: ByteArray): Int {
      val protocolId = ((bytes[2].toInt() and 0xff) shl 8) or (bytes[3].toInt() and 0xff)
      val pduLength = ((bytes[4].toInt() and 0xff) shl 8) or (bytes[5].toInt() and 0xff)
      if (protocolId != 0 || pduLength !in 2..(MAX_MODBUS_FRAME_BYTES - 6)) {
        throw IOException("tcp_invalid_modbus_frame")
      }
      return 6 + pduLength
    }
  }
}
