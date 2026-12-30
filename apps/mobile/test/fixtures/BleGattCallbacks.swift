import CoreBluetooth
import Foundation

@main struct BleGattCallbacks {
  static func main() async throws {
    let queue = DispatchQueue(label: "ble-gatt-callbacks")
    let readiness = BleCentralReadiness()
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      queue.async {
        readiness.wait(for: .unknown, until: .now() + .seconds(2), on: queue, continuation: continuation)
        readiness.update(.resetting)
        readiness.update(.poweredOn)
      }
    }
    for nextState in [CBManagerState.unauthorized, .unsupported, .poweredOff, .unknown] {
      do {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
          queue.async {
            readiness.wait(for: .unknown, until: .now() + .milliseconds(50), on: queue, continuation: continuation)
            readiness.update(nextState)
          }
        }
        fatalError("A powered-off, unavailable, or unresolved central cannot start an operation")
      } catch LingDeviceBleError.unavailable {}
    }

    let operations = BleGattOperations()
    let first = CBMutableCharacteristic(type: CBUUID(string: "1234"), properties: .read, value: nil, permissions: .readable)
    let other = CBMutableCharacteristic(type: CBUUID(string: "1234"), properties: .read, value: nil, permissions: .readable)
    let firstService = CBMutableService(type: CBUUID(string: "F00A"), primary: true)
    firstService.characteristics = [first]
    let otherService = CBMutableService(type: CBUUID(string: "F00B"), primary: true)
    otherService.characteristics = [other]
    let resolved = try LingDeviceBleStore.characteristic(in: [firstService, otherService], service: otherService.uuid, uuid: first.uuid)
    precondition(resolved === other)
    do {
      let _: String = try await withCheckedThrowingContinuation { continuation in
        queue.async {
          precondition(operations.read.start(handle: "a", context: first, continuation: continuation, queue: queue, timeoutMs: 20_000,
                                             invalidate: { fatalError("Disconnect must cancel the timeout") }))
          operations.fail(handle: "other", error: LingDeviceBleError.disconnected)
          precondition(operations.read.handle == "a")
          operations.fail(handle: "a", error: LingDeviceBleError.disconnected)
          operations.read.finish("a", .success("late callback"))
        }
      }
      fatalError("Disconnected read completed successfully")
    } catch LingDeviceBleError.disconnected {}

    do {
      let _: Void = try await withCheckedThrowingContinuation { continuation in
        queue.async {
          precondition(operations.notify.start(handle: "b", context: (other, true), continuation: continuation, queue: queue,
                                               timeoutMs: 50, invalidate: { operations.fail(handle: "b", error: LingDeviceBleError.disconnected) }))
        }
      }
      fatalError("A missing callback must time out")
    } catch LingDeviceBleError.operationTimeout {}

    let store = LingDeviceBleStore()
    store.close(handle: "absent")
    do {
      _ = try await store.discover(handle: "absent", timeoutMs: 500)
      fatalError("Missing connection was discovered")
    } catch LingDeviceBleError.invalidHandle {}
    do {
      try await store.write(handle: "absent", serviceUuid: "F00A", characteristicUuid: "1234", payloadBase64: "AQ==",
                            withResponse: false, timeoutMs: 500)
      fatalError("A missing connection acknowledged a write")
    } catch LingDeviceBleError.invalidHandle {}
  }
}
