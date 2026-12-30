import ExpoModulesCore
import Foundation
import Network

private final class LingDeviceTcpStore: @unchecked Sendable {
  private let lock = NSLock()
  private var connections: [String: LingDeviceTcpConnection] = [:]

  func open(host: String, port: Int, timeoutMs: Int, requiredInterfaceType: NWInterface.InterfaceType? = nil, tlsCertificateSha256: String? = nil) async throws -> String {
    let connection = try LingDeviceTcpConnection(host: host, port: port, requiredInterfaceType: requiredInterfaceType, tlsCertificateSha256: tlsCertificateSha256)
    try await connection.open(timeoutMs: timeoutMs)
    let handle = UUID().uuidString.lowercased()
    lock.withLock { connections[handle] = connection }
    return handle
  }

  func request(handle: String, payload: Data, timeoutMs: Int, framing: LingDeviceTcpFraming) async throws -> Data {
    guard let connection = get(handle) else { throw LingDeviceTcpError.invalidHandle }
    return try await connection.request(payload: payload, timeoutMs: timeoutMs, framing: framing)
  }

  func close(handle: String) throws {
    lock.lock()
    guard let connection = connections.removeValue(forKey: handle) else {
      lock.unlock()
      throw LingDeviceTcpError.invalidHandle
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

  private func get(_ handle: String) -> LingDeviceTcpConnection? {
    lock.lock()
    defer { lock.unlock() }
    return connections[handle]
  }
}

public final class LingDeviceTcpModule: Module {
  private let store = LingDeviceTcpStore()

  public func definition() -> ModuleDefinition {
    Name("LingDeviceTcp")

    AsyncFunction("open") { (host: String, port: Int, timeoutMs: Int) async throws -> String in
      try await self.store.open(host: host, port: port, timeoutMs: timeoutMs)
    }

    AsyncFunction("openWired") { (host: String, port: Int, timeoutMs: Int) async throws -> String in
      try await self.store.open(host: host, port: port, timeoutMs: timeoutMs, requiredInterfaceType: .wiredEthernet)
    }

    AsyncFunction("openTls") { (host: String, port: Int, timeoutMs: Int, certificateSha256: String) async throws -> String in
      try await self.store.open(host: host, port: port, timeoutMs: timeoutMs, tlsCertificateSha256: certificateSha256)
    }

    AsyncFunction("openWiredTls") { (host: String, port: Int, timeoutMs: Int, certificateSha256: String) async throws -> String in
      try await self.store.open(host: host, port: port, timeoutMs: timeoutMs, requiredInterfaceType: .wiredEthernet, tlsCertificateSha256: certificateSha256)
    }

    AsyncFunction("request") { (handle: String, payloadBase64: String, timeoutMs: Int, framingValue: String?) async throws -> String in
      guard let payload = Data(base64Encoded: payloadBase64), !payload.isEmpty,
            payload.count <= LingDeviceTcpConnection.maximumRequestBytes,
            payload.base64EncodedString() == payloadBase64 else {
        throw LingDeviceTcpError.invalidPayload
      }
      let framing = LingDeviceTcpFraming(rawValue: framingValue ?? LingDeviceTcpFraming.modbusTcp.rawValue)
      guard let framing else { throw LingDeviceTcpError.invalidFraming }
      let response = try await self.store.request(handle: handle, payload: payload, timeoutMs: timeoutMs, framing: framing)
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
