@preconcurrency import CoreBluetooth
#if os(iOS)
import ExpoModulesCore
#endif
import Foundation

enum LingDeviceBleError: LocalizedError {
  case unavailable
  case invalidPeripheral
  case invalidHandle
  case invalidUuid
  case invalidTimeout
  case invalidPayload
  case scanInProgress
  case operationInProgress
  case connectionFailed
  case connectionTimeout
  case disconnected
  case characteristicNotFound
  case operationTimeout
  case operationFailed(String)

  var errorDescription: String? {
    switch self {
    case .unavailable: return "ble_unavailable"
    case .invalidPeripheral: return "ble_invalid_peripheral"
    case .invalidHandle: return "ble_invalid_handle"
    case .invalidUuid: return "ble_invalid_uuid"
    case .invalidTimeout: return "ble_invalid_timeout"
    case .invalidPayload: return "ble_invalid_payload"
    case .scanInProgress: return "ble_scan_in_progress"
    case .operationInProgress: return "ble_operation_in_progress"
    case .connectionFailed: return "ble_connection_failed"
    case .connectionTimeout: return "ble_connection_timeout"
    case .disconnected: return "ble_disconnected"
    case .characteristicNotFound: return "ble_characteristic_not_found"
    case .operationTimeout: return "ble_operation_timeout"
    case .operationFailed(let detail): return "ble_operation_failed: \(detail)"
    }
  }
}

final class BleCentralReadiness {
  private var waiters: [UUID: (CheckedContinuation<Void, Error>, DispatchWorkItem)] = [:]

  func wait(for state: CBManagerState, until deadline: DispatchTime, on queue: DispatchQueue,
            continuation: CheckedContinuation<Void, Error>) {
    switch state {
    case .poweredOn: continuation.resume()
    case .unknown, .resetting:
      let id = UUID()
      let timer = DispatchWorkItem { [weak self] in
        self?.waiters.removeValue(forKey: id)?.0.resume(throwing: LingDeviceBleError.unavailable)
      }
      waiters[id] = (continuation, timer)
      queue.asyncAfter(deadline: deadline, execute: timer)
    default: continuation.resume(throwing: LingDeviceBleError.unavailable)
    }
  }

  func update(_ state: CBManagerState) {
    guard state != .unknown, state != .resetting else { return }
    let pending = waiters
    waiters.removeAll()
    for (continuation, timer) in pending.values {
      timer.cancel()
      if state == .poweredOn { continuation.resume() }
      else { continuation.resume(throwing: LingDeviceBleError.unavailable) }
    }
  }
}

final class BleGattOperation<Context, Value> {
  private(set) var handle: String?
  var context: Context?
  private var completion: CheckedContinuation<Value, Error>?
  private var timer: DispatchWorkItem?

  // All state and callbacks belong to the central manager's serial queue.
  func start(handle: String, context: Context, continuation: CheckedContinuation<Value, Error>,
             queue: DispatchQueue, timeoutMs: Int, invalidate: @escaping () -> Void) -> Bool {
    guard completion == nil else {
      continuation.resume(throwing: LingDeviceBleError.operationInProgress)
      return false
    }
    self.handle = handle
    self.context = context
    self.completion = continuation
    let timeout = DispatchWorkItem { [weak self] in
      guard let self, self.handle == handle else { return }
      self.finish(handle, .failure(LingDeviceBleError.operationTimeout))
      invalidate()
    }
    timer = timeout
    queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs), execute: timeout)
    return true
  }

  func finish(_ handle: String, _ result: Result<Value, Error>) {
    guard self.handle == handle, let completion else { return }
    self.handle = nil
    self.context = nil
    self.completion = nil
    timer?.cancel()
    timer = nil
    completion.resume(with: result)
  }
}

final class BleGattOperations {
  let discover = BleGattOperation<Set<ObjectIdentifier>, String>()
  let read = BleGattOperation<CBCharacteristic, String>()
  let write = BleGattOperation<CBCharacteristic, Void>()
  let notify = BleGattOperation<(CBCharacteristic, Bool), Void>()

  func fail(handle: String, error: Error) {
    discover.finish(handle, .failure(error))
    read.finish(handle, .failure(error))
    write.finish(handle, .failure(error))
    notify.finish(handle, .failure(error))
  }
}

final class LingDeviceBleStore: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate, @unchecked Sendable {
  private let queue = DispatchQueue(label: "com.lingstack.mobile.device-ble")
  private lazy var central = CBCentralManager(delegate: self, queue: queue)
  private let readiness = BleCentralReadiness()
  private var scanContinuation: CheckedContinuation<String, Error>?
  private var scanResults: [[String: Any]] = []
  private var scanTimer: DispatchWorkItem?
  private var pendingOpen: (peripheral: CBPeripheral, continuation: CheckedContinuation<String, Error>, timer: DispatchWorkItem?)?
  private let operations = BleGattOperations()
  private var connections: [String: CBPeripheral] = [:]
  private var handlesByPeripheral: [UUID: String] = [:]
  private var disconnecting = Set<UUID>()
  private var eventSink: (([String: Any]) -> Void)?

  func setEventSink(_ sink: @escaping ([String: Any]) -> Void) {
    queue.async { self.eventSink = sink }
  }

  func scan(serviceUuid: String?, timeoutMs: Int) async throws -> String {
    try validateTimeout(timeoutMs)
    let filter = try serviceUuid.map(parseUuid)
    let deadline = DispatchTime.now() + .milliseconds(timeoutMs)
    try await waitForPoweredOn(until: deadline)
    return try await withCheckedThrowingContinuation { continuation in
      queue.async { [self] in
        guard self.scanContinuation == nil else {
          continuation.resume(throwing: LingDeviceBleError.scanInProgress)
          return
        }
        guard self.central.state == .poweredOn else {
          continuation.resume(throwing: LingDeviceBleError.unavailable)
          return
        }
        self.scanResults = []
        self.scanContinuation = continuation
        self.central.scanForPeripherals(withServices: filter.map { [$0] }, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
        let timer = DispatchWorkItem { [weak self] in self?.finishScan() }
        self.scanTimer = timer
        self.queue.asyncAfter(deadline: deadline, execute: timer)
      }
    }
  }

  func open(peripheralId: String, timeoutMs: Int) async throws -> String {
    try validateTimeout(timeoutMs)
    guard let uuid = UUID(uuidString: peripheralId) else { throw LingDeviceBleError.invalidPeripheral }
    let deadline = DispatchTime.now() + .milliseconds(timeoutMs)
    try await waitForPoweredOn(until: deadline)
    return try await withCheckedThrowingContinuation { continuation in
      queue.async { [self] in
        guard self.central.state == .poweredOn else {
          continuation.resume(throwing: LingDeviceBleError.unavailable)
          return
        }
        guard self.pendingOpen == nil, self.handlesByPeripheral[uuid] == nil, !self.disconnecting.contains(uuid) else {
          continuation.resume(throwing: LingDeviceBleError.operationInProgress)
          return
        }
        let peripheral = self.central.retrievePeripherals(withIdentifiers: [uuid]).first
        guard let peripheral else {
          continuation.resume(throwing: LingDeviceBleError.invalidPeripheral)
          return
        }
        peripheral.delegate = self
        let timer = DispatchWorkItem { [weak self] in
          guard let self, let pending = self.pendingOpen else { return }
          self.pendingOpen = nil
          self.disconnecting.insert(pending.peripheral.identifier)
          self.central.cancelPeripheralConnection(pending.peripheral)
          pending.continuation.resume(throwing: LingDeviceBleError.connectionTimeout)
        }
        self.pendingOpen = (peripheral, continuation, timer)
        self.central.connect(peripheral, options: nil)
        self.queue.asyncAfter(deadline: deadline, execute: timer)
      }
    }
  }

  func discover(handle: String, timeoutMs: Int) async throws -> String {
    try validateTimeout(timeoutMs)
    return try await withCheckedThrowingContinuation { continuation in
      queue.async {
        guard let peripheral = self.connections[handle] else {
          continuation.resume(throwing: LingDeviceBleError.invalidHandle)
          return
        }
        if self.operations.discover.start(handle: handle, context: [], continuation: continuation, queue: self.queue,
                                        timeoutMs: timeoutMs, invalidate: { self.disconnect(handle) }) {
          peripheral.discoverServices(nil)
        }
      }
    }
  }

  func read(handle: String, serviceUuid: String, characteristicUuid: String, timeoutMs: Int) async throws -> String {
    try await withCharacteristic(handle, serviceUuid, characteristicUuid, timeoutMs) { peripheral, characteristic, continuation in
      if self.operations.read.start(handle: handle, context: characteristic, continuation: continuation, queue: self.queue,
                                  timeoutMs: timeoutMs, invalidate: { self.disconnect(handle) }) {
        peripheral.readValue(for: characteristic)
      }
    }
  }

  func write(handle: String, serviceUuid: String, characteristicUuid: String, payloadBase64: String, withResponse: Bool, timeoutMs: Int) async throws {
    guard let payload = Data(base64Encoded: payloadBase64), !payload.isEmpty, payload.count <= 512 else {
      throw LingDeviceBleError.invalidPayload
    }
    let _: Void = try await withCharacteristic(handle, serviceUuid, characteristicUuid, timeoutMs) { peripheral, characteristic, continuation in
      let writeType: CBCharacteristicWriteType = withResponse ? .withResponse : .withoutResponse
      guard characteristic.properties.contains(withResponse ? .write : .writeWithoutResponse),
            payload.count <= peripheral.maximumWriteValueLength(for: writeType) else {
        continuation.resume(throwing: LingDeviceBleError.invalidPayload)
        return
      }
      if !withResponse {
        guard self.operations.write.handle == nil, peripheral.canSendWriteWithoutResponse else {
          continuation.resume(throwing: LingDeviceBleError.operationInProgress)
          return
        }
        peripheral.writeValue(payload, for: characteristic, type: writeType)
        continuation.resume()
      } else if self.operations.write.start(handle: handle, context: characteristic, continuation: continuation, queue: self.queue,
                                          timeoutMs: timeoutMs, invalidate: { self.disconnect(handle) }) {
        peripheral.writeValue(payload, for: characteristic, type: writeType)
      }
    }
  }

  func setNotify(handle: String, serviceUuid: String, characteristicUuid: String, enabled: Bool, timeoutMs: Int) async throws {
    try await withCharacteristic(handle, serviceUuid, characteristicUuid, timeoutMs) { peripheral, characteristic, continuation in
      if self.operations.notify.start(handle: handle, context: (characteristic, enabled), continuation: continuation, queue: self.queue,
                                    timeoutMs: timeoutMs, invalidate: { self.disconnect(handle) }) {
        peripheral.setNotifyValue(enabled, for: characteristic)
      }
    }
  }

  func close(handle: String) {
    queue.sync { disconnect(handle) }
  }

  func closeAll() {
    queue.sync {
      for handle in Array(connections.values).compactMap({ handlesByPeripheral[$0.identifier] }) {
        disconnect(handle)
      }
      if let pending = pendingOpen {
        pendingOpen = nil
        pending.timer?.cancel()
        disconnecting.insert(pending.peripheral.identifier)
        central.cancelPeripheralConnection(pending.peripheral)
        pending.continuation.resume(throwing: LingDeviceBleError.disconnected)
      }
      if let continuation = scanContinuation {
        scanContinuation = nil
        scanTimer?.cancel()
        scanTimer = nil
        central.stopScan()
        continuation.resume(throwing: LingDeviceBleError.disconnected)
      }
    }
  }

  private func disconnect(_ handle: String) {
    guard let peripheral = removeConnection(handle, error: LingDeviceBleError.disconnected) else { return }
    disconnecting.insert(peripheral.identifier)
    central.cancelPeripheralConnection(peripheral)
  }

  @discardableResult
  private func removeConnection(_ handle: String, error: Error) -> CBPeripheral? {
    operations.fail(handle: handle, error: error)
    guard let peripheral = connections.removeValue(forKey: handle) else { return nil }
    handlesByPeripheral.removeValue(forKey: peripheral.identifier)
    return peripheral
  }

  static func characteristic(in services: [CBService], service: CBUUID, uuid: CBUUID) throws -> CBCharacteristic {
    let matches = services.filter { $0.uuid == service }.flatMap { $0.characteristics ?? [] }.filter { $0.uuid == uuid }
    guard matches.count == 1 else { throw LingDeviceBleError.characteristicNotFound }
    return matches[0]
  }

  private func withCharacteristic<Value>(_ handle: String, _ serviceUuid: String, _ characteristicUuid: String, _ timeoutMs: Int,
                                         perform: @escaping (CBPeripheral, CBCharacteristic, CheckedContinuation<Value, Error>) -> Void) async throws -> Value {
    try validateTimeout(timeoutMs)
    let service = try parseUuid(serviceUuid)
    let uuid = try parseUuid(characteristicUuid)
    return try await withCheckedThrowingContinuation { continuation in
      queue.async {
        guard let peripheral = self.connections[handle] else {
          continuation.resume(throwing: LingDeviceBleError.invalidHandle)
          return
        }
        do { perform(peripheral, try Self.characteristic(in: peripheral.services ?? [], service: service, uuid: uuid), continuation) }
        catch { continuation.resume(throwing: error) }
      }
    }
  }

  private func parseUuid(_ value: String) throws -> CBUUID {
    guard value.range(of: "^(?:[0-9A-Fa-f]{4}|[0-9A-Fa-f]{8}|[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})$", options: .regularExpression) != nil else {
      throw LingDeviceBleError.invalidUuid
    }
    return CBUUID(string: value)
  }

  private func finishScan() {
    guard let continuation = scanContinuation else { return }
    scanContinuation = nil
    scanTimer?.cancel()
    scanTimer = nil
    central.stopScan()
    do {
      let data = try JSONSerialization.data(withJSONObject: scanResults, options: [])
      continuation.resume(returning: String(decoding: data, as: UTF8.self))
    } catch {
      continuation.resume(throwing: LingDeviceBleError.operationFailed("scan_result_encoding"))
    }
  }

  private func waitForPoweredOn(until deadline: DispatchTime) async throws {
    try await withCheckedThrowingContinuation { continuation in
      queue.async { self.readiness.wait(for: self.central.state, until: deadline, on: self.queue, continuation: continuation) }
    }
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    readiness.update(central.state)
    guard central.state != .poweredOn else { return }
    if let pending = pendingOpen {
      self.pendingOpen = nil
      pending.timer?.cancel()
      pending.continuation.resume(throwing: LingDeviceBleError.unavailable)
    }
    for handle in Array(connections.keys) { removeConnection(handle, error: LingDeviceBleError.unavailable) }
    disconnecting.removeAll()
    if let continuation = scanContinuation {
      scanContinuation = nil
      scanTimer?.cancel()
      scanTimer = nil
      continuation.resume(throwing: LingDeviceBleError.unavailable)
    }
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
    guard scanContinuation != nil else { return }
    var result: [String: Any] = ["peripheralId": peripheral.identifier.uuidString]
    if let name = peripheral.name, !name.isEmpty { result["name"] = name }
    result["rssi"] = RSSI.intValue
    if let uuids = advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] {
      result["serviceUuids"] = uuids.map(\.uuidString)
    }
    if !scanResults.contains(where: { $0["peripheralId"] as? String == peripheral.identifier.uuidString }) {
      scanResults.append(result)
    }
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    if disconnecting.contains(peripheral.identifier) {
      central.cancelPeripheralConnection(peripheral)
      return
    }
    guard let pending = pendingOpen, pending.peripheral.identifier == peripheral.identifier else { return }
    pending.timer?.cancel()
    pendingOpen = nil
    let handle = UUID().uuidString.lowercased()
    connections[handle] = peripheral
    handlesByPeripheral[peripheral.identifier] = handle
    pending.continuation.resume(returning: handle)
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    disconnecting.remove(peripheral.identifier)
    guard let pending = pendingOpen, pending.peripheral.identifier == peripheral.identifier else { return }
    pending.timer?.cancel()
    pendingOpen = nil
    pending.continuation.resume(throwing: error.map { LingDeviceBleError.operationFailed($0.localizedDescription) } ?? LingDeviceBleError.connectionFailed)
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    disconnecting.remove(peripheral.identifier)
    if let pending = pendingOpen, pending.peripheral.identifier == peripheral.identifier {
      pendingOpen = nil
      pending.timer?.cancel()
      pending.continuation.resume(throwing: LingDeviceBleError.disconnected)
    }
    if let handle = handlesByPeripheral[peripheral.identifier] { removeConnection(handle, error: LingDeviceBleError.disconnected) }
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    guard let handle = handlesByPeripheral[peripheral.identifier], operations.discover.handle == handle else { return }
    if let error {
      operations.discover.finish(handle, .failure(LingDeviceBleError.operationFailed(error.localizedDescription)))
      return
    }
    guard let services = peripheral.services else {
      operations.discover.finish(handle, .failure(LingDeviceBleError.operationFailed("services_unavailable")))
      return
    }
    operations.discover.context = Set(services.map { ObjectIdentifier($0) })
    for service in services { peripheral.discoverCharacteristics(nil, for: service) }
    if services.isEmpty { finishDiscover(peripheral, handle: handle) }
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    guard let handle = handlesByPeripheral[peripheral.identifier], operations.discover.handle == handle,
          operations.discover.context?.remove(ObjectIdentifier(service)) != nil else { return }
    if let error {
      operations.discover.finish(handle, .failure(LingDeviceBleError.operationFailed(error.localizedDescription)))
    } else if operations.discover.context?.isEmpty == true {
      finishDiscover(peripheral, handle: handle)
    }
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let handle = handlesByPeripheral[peripheral.identifier] else { return }
    if operations.read.handle == handle, operations.read.context === characteristic {
      if let error {
        operations.read.finish(handle, .failure(LingDeviceBleError.operationFailed(error.localizedDescription)))
      } else if let value = characteristic.value {
        operations.read.finish(handle, .success(value.base64EncodedString()))
      } else {
        operations.read.finish(handle, .failure(LingDeviceBleError.operationFailed("empty_read")))
      }
      return
    }
    guard error == nil, characteristic.isNotifying, let service = characteristic.service, let value = characteristic.value else { return }
    eventSink?(["handle": handle, "serviceUuid": service.uuid.uuidString,
                "characteristicUuid": characteristic.uuid.uuidString, "valueBase64": value.base64EncodedString()])
  }

  func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let handle = handlesByPeripheral[peripheral.identifier], operations.write.handle == handle, operations.write.context === characteristic else { return }
    if let error { operations.write.finish(handle, .failure(LingDeviceBleError.operationFailed(error.localizedDescription))) }
    else { operations.write.finish(handle, .success(())) }
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
    guard let handle = handlesByPeripheral[peripheral.identifier], operations.notify.handle == handle,
          let (expected, enabled) = operations.notify.context, expected === characteristic else { return }
    if let error { operations.notify.finish(handle, .failure(LingDeviceBleError.operationFailed(error.localizedDescription))) }
    else if characteristic.isNotifying == enabled { operations.notify.finish(handle, .success(())) }
    else { operations.notify.finish(handle, .failure(LingDeviceBleError.operationFailed("notification_state_mismatch"))) }
  }

  private func finishDiscover(_ peripheral: CBPeripheral, handle: String) {
    let services = (peripheral.services ?? []).map { service -> [String: Any] in
      ["uuid": service.uuid.uuidString, "characteristics": (service.characteristics ?? []).map { item -> [String: Any] in
        ["uuid": item.uuid.uuidString, "properties": properties(item.properties)]
      }]
    }
    do {
      let data = try JSONSerialization.data(withJSONObject: services)
      operations.discover.finish(handle, .success(String(decoding: data, as: UTF8.self)))
    } catch { operations.discover.finish(handle, .failure(error)) }
  }

  private func properties(_ properties: CBCharacteristicProperties) -> [String] {
    var result: [String] = []
    if properties.contains(.read) { result.append("read") }
    if properties.contains(.write) { result.append("write") }
    if properties.contains(.writeWithoutResponse) { result.append("write_without_response") }
    if properties.contains(.notify) { result.append("notify") }
    if properties.contains(.indicate) { result.append("indicate") }
    return result
  }

  private func validateTimeout(_ timeoutMs: Int) throws {
    guard (100...120_000).contains(timeoutMs) else { throw LingDeviceBleError.invalidTimeout }
  }
}

#if os(iOS)
public final class LingDeviceBleModule: Module {
  private let store = LingDeviceBleStore()

  public func definition() -> ModuleDefinition {
    Name("LingDeviceBle")
    Events("onNotification")

    OnCreate { [self] in
      self.store.setEventSink { [weak self] payload in self?.sendEvent("onNotification", payload) }
    }

    AsyncFunction("scan") { (serviceUuid: String?, timeoutMs: Int) async throws -> String in
      try await self.store.scan(serviceUuid: serviceUuid, timeoutMs: timeoutMs)
    }
    AsyncFunction("open") { (peripheralId: String, timeoutMs: Int) async throws -> String in
      try await self.store.open(peripheralId: peripheralId, timeoutMs: timeoutMs)
    }
    AsyncFunction("discover") { (handle: String, timeoutMs: Int) async throws -> String in
      try await self.store.discover(handle: handle, timeoutMs: timeoutMs)
    }
    AsyncFunction("read") { (handle: String, serviceUuid: String, characteristicUuid: String, timeoutMs: Int) async throws -> String in
      try await self.store.read(handle: handle, serviceUuid: serviceUuid, characteristicUuid: characteristicUuid, timeoutMs: timeoutMs)
    }
    AsyncFunction("write") { (handle: String, serviceUuid: String, characteristicUuid: String, payloadBase64: String, withResponse: Bool, timeoutMs: Int) async throws -> Void in
      try await self.store.write(handle: handle, serviceUuid: serviceUuid, characteristicUuid: characteristicUuid, payloadBase64: payloadBase64, withResponse: withResponse, timeoutMs: timeoutMs)
    }
    AsyncFunction("subscribe") { (handle: String, serviceUuid: String, characteristicUuid: String, timeoutMs: Int) async throws -> Void in
      try await self.store.setNotify(handle: handle, serviceUuid: serviceUuid, characteristicUuid: characteristicUuid, enabled: true, timeoutMs: timeoutMs)
    }
    AsyncFunction("unsubscribe") { (handle: String, serviceUuid: String, characteristicUuid: String, timeoutMs: Int) async throws -> Void in
      try await self.store.setNotify(handle: handle, serviceUuid: serviceUuid, characteristicUuid: characteristicUuid, enabled: false, timeoutMs: timeoutMs)
    }
    Function("close") { (handle: String) throws -> Void in
      self.store.close(handle: handle)
    }

    OnDestroy {
      self.store.closeAll()
    }
  }
}
#endif
