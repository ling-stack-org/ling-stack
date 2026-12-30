import ExpoModulesCore
import Foundation
import Network

private final class LingDeviceUdpStore: @unchecked Sendable {
  private let lock = NSLock()
  private var connections: [String: LingDeviceUdpConnection] = [:]

  func open(host: String, port: Int, timeoutMs: Int, requiredInterfaceType: NWInterface.InterfaceType? = nil) async throws -> String {
    let connection = try LingDeviceUdpConnection(host: host, port: port, requiredInterfaceType: requiredInterfaceType)
    try await connection.open(timeoutMs: timeoutMs)
    let handle = UUID().uuidString.lowercased()
    lock.withLock { connections[handle] = connection }
    return handle
  }

  func request(handle: String, payload: Data, timeoutMs: Int) async throws -> Data {
    guard let connection = get(handle) else { throw LingDeviceUdpError.invalidHandle }
    return try await connection.request(payload: payload, timeoutMs: timeoutMs)
  }

  func close(handle: String) throws {
    lock.lock()
    guard let connection = connections.removeValue(forKey: handle) else {
      lock.unlock()
      throw LingDeviceUdpError.invalidHandle
    }
    lock.unlock()
    connection.close()
  }

  func closeAll() {
    lock.lock()
    let values = Array(connections.values)
    connections.removeAll()
    lock.unlock()
    values.forEach { $0.close() }
  }

  private func get(_ handle: String) -> LingDeviceUdpConnection? {
    lock.lock()
    defer { lock.unlock() }
    return connections[handle]
  }
}

public final class LingDeviceUdpModule: Module {
  private let store = LingDeviceUdpStore()

  public func definition() -> ModuleDefinition {
    Name("LingDeviceUdp")

    AsyncFunction("open") { (host: String, port: Int, timeoutMs: Int) async throws -> String in
      try await self.store.open(host: host, port: port, timeoutMs: timeoutMs)
    }

    AsyncFunction("openWired") { (host: String, port: Int, timeoutMs: Int) async throws -> String in
      try await self.store.open(host: host, port: port, timeoutMs: timeoutMs, requiredInterfaceType: .wiredEthernet)
    }

    AsyncFunction("request") { (handle: String, payloadBase64: String, timeoutMs: Int) async throws -> String in
      guard let payload = Data(base64Encoded: payloadBase64), !payload.isEmpty,
            payload.count <= LingDeviceUdpConnection.maximumRequestBytes,
            payload.base64EncodedString() == payloadBase64 else {
        throw LingDeviceUdpError.invalidPayload
      }
      let response = try await self.store.request(handle: handle, payload: payload, timeoutMs: timeoutMs)
      return response.base64EncodedString()
    }

    AsyncFunction("close") { (handle: String) throws in
      try self.store.close(handle: handle)
    }

    OnDestroy {
      self.store.closeAll()
    }
  }
}
