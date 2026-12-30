package expo.modules.lingdeviceble

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothManager
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference

class LingDeviceBleModule : Module() {
  private val connections = ConcurrentHashMap<String, DeviceBleConnection>()
  private val scanLock = Any()
  private var scanner: BluetoothLeScanner? = null
  private var activeScan: ScanCallback? = null

  override fun definition() = ModuleDefinition {
    Name("LingDeviceBle")
    Events("onNotification")

    AsyncFunction("scan") Coroutine { serviceUuid: String?, timeoutMs: Int ->
      requireTimeout(timeoutMs)
      requireScanPermission()
      val adapter = bluetoothAdapter()
      val bleScanner = adapter.bluetoothLeScanner ?: error("ble_unavailable")
      val results = linkedMapOf<String, JSONObject>()
      val callback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
          val device = result.device
          val objectValue = JSONObject().apply {
            put("peripheralId", device.address)
            result.scanRecord?.deviceName?.takeIf { it.isNotBlank() }?.let { put("name", it) }
            put("rssi", result.rssi)
            val advertised = result.scanRecord?.serviceUuids?.map { it.uuid.toString() }
            if (!advertised.isNullOrEmpty()) put("serviceUuids", JSONArray(advertised))
          }
          synchronized(results) { results[device.address] = objectValue }
        }
      }
      synchronized(scanLock) {
        if (activeScan != null) error("ble_scan_in_progress")
        val filters = serviceUuid?.let { listOf(ScanFilter.Builder().setServiceUuid(android.os.ParcelUuid.fromString(normalizeUuid(it))).build()) }
        bleScanner.startScan(filters, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), callback)
        scanner = bleScanner
        activeScan = callback
      }
      try {
        kotlinx.coroutines.delay(timeoutMs.toLong())
      } finally {
        synchronized(scanLock) {
          if (activeScan === callback) {
            bleScanner.stopScan(callback)
            activeScan = null
            scanner = null
          }
        }
      }
      synchronized(results) { JSONArray(results.values.toList()).toString() }
    }

    AsyncFunction("open") Coroutine { peripheralId: String, timeoutMs: Int ->
      requireTimeout(timeoutMs)
      requirePermission(Manifest.permission.BLUETOOTH_CONNECT)
      val device = bluetoothAdapter().getRemoteDevice(peripheralId)
      val handle = UUID.randomUUID().toString().lowercase()
      val context = requireNotNull(appContext.reactContext) { "ble_context_unavailable" }
      val connection = DeviceBleConnection(handle, context, device) { payload -> sendEvent("onNotification", payload) }
      connection.open(timeoutMs)
      connections[handle] = connection
      handle
    }

    AsyncFunction("discover") Coroutine { handle: String, timeoutMs: Int ->
      requireTimeout(timeoutMs)
      requirePermission(Manifest.permission.BLUETOOTH_CONNECT)
      connections[handle]?.discover(timeoutMs) ?: error("ble_invalid_handle")
    }

    AsyncFunction("read") Coroutine { handle: String, serviceUuid: String, characteristicUuid: String, timeoutMs: Int ->
      requireTimeout(timeoutMs)
      requirePermission(Manifest.permission.BLUETOOTH_CONNECT)
      connections[handle]?.read(serviceUuid, characteristicUuid, timeoutMs) ?: error("ble_invalid_handle")
    }

    AsyncFunction("write") Coroutine { handle: String, serviceUuid: String, characteristicUuid: String, payloadBase64: String, withResponse: Boolean, timeoutMs: Int ->
      requireTimeout(timeoutMs)
      requirePermission(Manifest.permission.BLUETOOTH_CONNECT)
      connections[handle]?.write(serviceUuid, characteristicUuid, payloadBase64, withResponse, timeoutMs) ?: error("ble_invalid_handle")
    }

    AsyncFunction("subscribe") Coroutine { handle: String, serviceUuid: String, characteristicUuid: String, timeoutMs: Int ->
      requireTimeout(timeoutMs)
      requirePermission(Manifest.permission.BLUETOOTH_CONNECT)
      connections[handle]?.setNotify(serviceUuid, characteristicUuid, true, timeoutMs) ?: error("ble_invalid_handle")
    }

    AsyncFunction("unsubscribe") Coroutine { handle: String, serviceUuid: String, characteristicUuid: String, timeoutMs: Int ->
      requireTimeout(timeoutMs)
      requirePermission(Manifest.permission.BLUETOOTH_CONNECT)
      connections[handle]?.setNotify(serviceUuid, characteristicUuid, false, timeoutMs) ?: error("ble_invalid_handle")
    }

    Function("close") { handle: String ->
      requirePermission(Manifest.permission.BLUETOOTH_CONNECT)
      connections.remove(handle)?.close()
    }

    OnDestroy {
      synchronized(scanLock) {
        val callback = activeScan
        if (callback != null) scanner?.stopScan(callback)
        activeScan = null
        scanner = null
      }
      connections.values.forEach { it.close() }
      connections.clear()
    }
  }

  private fun bluetoothAdapter(): BluetoothAdapter {
    val context = requireNotNull(appContext.reactContext) { "ble_context_unavailable" }
    val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager ?: error("ble_unavailable")
    return manager.adapter ?: error("ble_unavailable")
  }

  private fun requirePermission(permission: String) {
    val context = requireNotNull(appContext.reactContext) { "ble_context_unavailable" }
    if (Build.VERSION.SDK_INT >= 31 && context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
      error("ble_permission_denied")
    }
  }

  private fun requireScanPermission() {
    if (Build.VERSION.SDK_INT >= 31) {
      requirePermission(Manifest.permission.BLUETOOTH_SCAN)
    } else {
      val context = requireNotNull(appContext.reactContext) { "ble_context_unavailable" }
      if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
        error("ble_permission_denied")
      }
    }
  }

  private fun requireTimeout(timeoutMs: Int) {
    require(timeoutMs in 100..120_000) { "ble_invalid_timeout" }
  }

  private class DeviceBleConnection(
    private val handle: String,
    private val context: Context,
    private val device: BluetoothDevice,
    private val emitNotification: (Map<String, Any>) -> Unit,
  ) {
    private val operation = Mutex()
    private val characteristics = ConcurrentHashMap<String, BluetoothGattCharacteristic>()
    @Volatile private var gatt: BluetoothGatt? = null
    private val openReply = GattReply<Unit>()
    private val discoverReply = GattReply<String>()
    private val readReply = GattReply<String>()
    private val writeReply = GattReply<Unit>()
    private val notifyReply = GattReply<Unit>()

    private val callback = object : BluetoothGattCallback() {
      override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (newState == BluetoothGatt.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
          if (!gatt.discoverServices()) openReply.fail("ble_operation_failed")
        } else if (newState == BluetoothGatt.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
          close()
        }
      }

      override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        if (status != BluetoothGatt.GATT_SUCCESS) {
          openReply.fail("ble_operation_failed")
          discoverReply.fail("ble_operation_failed")
          return
        }
        characteristics.clear()
        gatt.services.forEach { service -> service.characteristics.forEach { characteristics[key(service.uuid, it.uuid)] = it } }
        openReply.succeed(Unit)
        discoverReply.succeed(snapshot(gatt.services))
      }

      @Suppress("DEPRECATION")
      override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
        if (status != BluetoothGatt.GATT_SUCCESS || characteristic.value == null) readReply.fail("ble_operation_failed")
        else readReply.succeed(Base64.encodeToString(characteristic.value, Base64.NO_WRAP))
      }

      override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS) writeReply.succeed(Unit) else writeReply.fail("ble_operation_failed")
      }

      override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS) notifyReply.succeed(Unit) else notifyReply.fail("ble_operation_failed")
      }

      @Suppress("DEPRECATION")
      override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
        emitNotification(mapOf(
          "handle" to handle,
          "serviceUuid" to (characteristic.service?.uuid?.toString() ?: ""),
          "characteristicUuid" to characteristic.uuid.toString(),
          "valueBase64" to Base64.encodeToString(characteristic.value ?: ByteArray(0), Base64.NO_WRAP),
        ))
      }
    }

    suspend fun open(timeoutMs: Int) {
      var connected = false
      try {
        withTimeout(timeoutMs.toLong()) {
          openReply.await {
            synchronized(this@DeviceBleConnection) {
              gatt = device.connectGatt(context, false, callback)
              gatt != null
            }
          }
        }
        connected = true
      } finally {
        if (!connected) close()
      }
    }

    suspend fun discover(timeoutMs: Int): String = withGatt(timeoutMs) { active ->
      if (active.services.isNotEmpty()) snapshot(active.services)
      else discoverReply.await { active.discoverServices() }
    }

    suspend fun read(serviceUuid: String, characteristicUuid: String, timeoutMs: Int): String = withGatt(timeoutMs) { active ->
      val characteristic = requireCharacteristic(serviceUuid, characteristicUuid)
      readReply.await { active.readCharacteristic(characteristic) }
    }

    @Suppress("DEPRECATION")
    suspend fun write(serviceUuid: String, characteristicUuid: String, payloadBase64: String, withResponse: Boolean, timeoutMs: Int) = withGatt(timeoutMs) { active ->
      val payload = try { Base64.decode(payloadBase64, Base64.DEFAULT) } catch (error: IllegalArgumentException) {
        throw IllegalArgumentException("ble_invalid_payload", error)
      }
      require(payload.isNotEmpty() && payload.size <= 512) { "ble_invalid_payload" }
      val characteristic = requireCharacteristic(serviceUuid, characteristicUuid)
      characteristic.writeType = if (withResponse) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
      characteristic.value = payload
      writeReply.await { active.writeCharacteristic(characteristic) }
    }

    @Suppress("DEPRECATION")
    suspend fun setNotify(serviceUuid: String, characteristicUuid: String, enabled: Boolean, timeoutMs: Int) = withGatt(timeoutMs) { active ->
      val characteristic = requireCharacteristic(serviceUuid, characteristicUuid)
      val descriptor = characteristic.getDescriptor(CCC_DESCRIPTOR) ?: error("ble_characteristic_not_found")
      if (!active.setCharacteristicNotification(characteristic, enabled)) error("ble_operation_failed")
      descriptor.value = when {
        !enabled -> BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
        characteristic.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0 -> BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        else -> BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
      }
      notifyReply.await { active.writeDescriptor(descriptor) }
    }

    private suspend fun <T> withGatt(timeoutMs: Int, block: suspend (BluetoothGatt) -> T): T =
      withTimeout(timeoutMs.toLong()) {
        operation.withLock {
          val active = gatt ?: error("ble_disconnected")
          try {
            block(active)
          } catch (error: CancellationException) {
            // A late callback cannot identify the timed-out operation on a reused GATT connection.
            close()
            throw error
          }
        }
      }

    fun close() {
      val active = synchronized(this) { gatt.also { gatt = null } }
      openReply.fail("ble_disconnected")
      discoverReply.fail("ble_disconnected")
      readReply.fail("ble_disconnected")
      writeReply.fail("ble_disconnected")
      notifyReply.fail("ble_disconnected")
      active?.close()
    }

    private fun requireCharacteristic(serviceUuid: String, characteristicUuid: String): BluetoothGattCharacteristic {
      return characteristics[key(UUID.fromString(normalizeUuid(serviceUuid)), UUID.fromString(normalizeUuid(characteristicUuid)))] ?: error("ble_characteristic_not_found")
    }

    private fun key(service: UUID, characteristic: UUID): String = "${service}:$characteristic"

    private fun snapshot(services: List<BluetoothGattService>): String {
      val array = JSONArray()
      services.forEach { service ->
        val characteristics = JSONArray()
        service.characteristics.forEach { characteristic ->
          val properties = JSONArray()
          if (characteristic.properties and BluetoothGattCharacteristic.PROPERTY_READ != 0) properties.put("read")
          if (characteristic.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0) properties.put("write")
          if (characteristic.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0) properties.put("write_without_response")
          if (characteristic.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0) properties.put("notify")
          if (characteristic.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0) properties.put("indicate")
          characteristics.put(JSONObject().put("uuid", characteristic.uuid.toString()).put("properties", properties))
        }
        array.put(JSONObject().put("uuid", service.uuid.toString()).put("characteristics", characteristics))
      }
      return array.toString()
    }

    private companion object {
      val CCC_DESCRIPTOR: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    }
  }
}

internal class GattReply<T> {
  private val pending = AtomicReference<CompletableDeferred<T>?>(null)

  suspend fun await(start: () -> Boolean): T {
    val reply = CompletableDeferred<T>()
    check(pending.compareAndSet(null, reply)) { "ble_operation_in_progress" }
    try {
      if (!start()) error("ble_operation_failed")
      return reply.await()
    } finally {
      pending.compareAndSet(reply, null)
    }
  }

  fun succeed(value: T) { pending.get()?.complete(value) }
  fun fail(reason: String) { pending.get()?.completeExceptionally(IllegalStateException(reason)) }
}

private fun normalizeUuid(value: String): String {
  require(value.matches(Regex("^(?:[0-9a-fA-F]{4}|[0-9a-fA-F]{8}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$"))) { "ble_invalid_uuid" }
  return if (value.length == 4) "0000$value-0000-1000-8000-00805f9b34fb" else if (value.length == 8) "$value-0000-1000-8000-00805f9b34fb" else value
}
