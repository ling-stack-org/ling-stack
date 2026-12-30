import Foundation
import Network

enum LingDeviceUdpError: LocalizedError {
  case invalidHost
  case invalidPort
  case invalidTimeout
  case invalidHandle
  case invalidPayload
  case connectionFailed(String)
  case connectionTimeout
  case connectionClosed
  case responseTooLarge
  case responseTimeout
  case wiredInterfaceUnavailable
  case wiredInterfaceChanged

  var errorDescription: String? {
    switch self {
    case .invalidHost: return "invalid_udp_host"
    case .invalidPort: return "invalid_udp_port"
    case .invalidTimeout: return "invalid_udp_timeout"
    case .invalidHandle: return "udp_invalid_handle"
    case .invalidPayload: return "invalid_udp_payload"
    case .connectionFailed(let detail): return "udp_connection_failed: \(detail)"
    case .connectionTimeout: return "udp_connection_timeout"
    case .connectionClosed: return "udp_connection_closed"
    case .responseTooLarge: return "udp_response_too_large"
    case .responseTimeout: return "udp_response_timeout"
    case .wiredInterfaceUnavailable: return "udp_wired_interface_unavailable"
    case .wiredInterfaceChanged: return "udp_wired_interface_changed"
    }
  }
}

final class LingDeviceUdpConnection: @unchecked Sendable {
  static let maximumRequestBytes = 64 * 1024
  private static let maximumResponseBytes = 1024 * 1024
  private let queue: DispatchQueue
  private let connection: NWConnection
  private let requiredInterfaceType: NWInterface.InterfaceType?
  private var boundInterface: NWInterface?
  private var opening: CheckedContinuation<Void, Error>?
  private var openTimeout: DispatchWorkItem?
  private var closed = false
  private var pending: CheckedContinuation<Data, Error>?
  private var pendingTimeout: DispatchWorkItem?

  init(host: String, port: Int, requiredInterfaceType: NWInterface.InterfaceType? = nil) throws {
    guard !host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw LingDeviceUdpError.invalidHost }
    guard (1...65_535).contains(port), let nwPort = NWEndpoint.Port(rawValue: UInt16(port)) else { throw LingDeviceUdpError.invalidPort }
    queue = DispatchQueue(label: "com.lingstack.mobile.device-udp.\(UUID().uuidString)")
    self.requiredInterfaceType = requiredInterfaceType
    let parameters = NWParameters.udp
    if let requiredInterfaceType { parameters.requiredInterfaceType = requiredInterfaceType }
    connection = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: parameters)
  }

  func open(timeoutMs: Int) async throws {
    try Self.validateTimeout(timeoutMs)
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      queue.async { [self] in
        guard !closed else { continuation.resume(throwing: LingDeviceUdpError.connectionClosed); return }
        opening = continuation
        if self.requiredInterfaceType != nil {
          self.connection.pathUpdateHandler = { [weak self] path in
            guard let self else { return }
            self.queue.async {
              guard !self.closed else { return }
              guard let current = self.requiredInterface(in: path) else {
                if self.boundInterface != nil { self.terminate(LingDeviceUdpError.wiredInterfaceUnavailable) }
                return
              }
              if let bound = self.boundInterface, current != bound {
                self.terminate(LingDeviceUdpError.wiredInterfaceChanged)
              }
            }
          }
        }
        connection.stateUpdateHandler = { [weak self] state in
          guard let self else { return }
          switch state {
          case .ready:
            if let requiredInterfaceType = self.requiredInterfaceType {
              guard let current = self.requiredInterface(in: self.connection.currentPath), current.type == requiredInterfaceType else {
                self.terminate(LingDeviceUdpError.wiredInterfaceUnavailable)
                return
              }
              self.boundInterface = current
            }
            openTimeout?.cancel(); openTimeout = nil
            opening?.resume(); opening = nil
          case .failed(let error): terminate(LingDeviceUdpError.connectionFailed(error.localizedDescription))
          case .cancelled: terminate(LingDeviceUdpError.connectionClosed)
          default: break
          }
        }
        let timeout = DispatchWorkItem { [weak self] in
          guard let self, self.opening != nil else { return }
          self.terminate(LingDeviceUdpError.connectionTimeout)
        }
        openTimeout = timeout
        queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs), execute: timeout)
        connection.start(queue: queue)
      }
    }
  }

  func request(payload: Data, timeoutMs: Int) async throws -> Data {
    try Self.validateTimeout(timeoutMs)
    guard !payload.isEmpty, payload.count <= Self.maximumRequestBytes else { throw LingDeviceUdpError.invalidPayload }
    return try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Data, Error>) in
      queue.async { [self] in
        guard !closed else { continuation.resume(throwing: LingDeviceUdpError.connectionClosed); return }
        if self.requiredInterfaceType != nil {
          guard let current = self.requiredInterface(in: self.connection.currentPath) else {
            self.terminate(LingDeviceUdpError.wiredInterfaceUnavailable)
            continuation.resume(throwing: LingDeviceUdpError.wiredInterfaceUnavailable)
            return
          }
          if current != self.boundInterface {
            self.terminate(LingDeviceUdpError.wiredInterfaceChanged)
            continuation.resume(throwing: LingDeviceUdpError.wiredInterfaceChanged)
            return
          }
        }
        guard pending == nil else {
          continuation.resume(throwing: LingDeviceUdpError.connectionFailed("udp_request_in_progress"))
          return
        }
        pending = continuation
        let timeout = DispatchWorkItem { [weak self] in
          guard let self, self.pending != nil else { return }
          // A pending receive cannot be reused safely by another request.
          self.terminate(LingDeviceUdpError.responseTimeout)
        }
        pendingTimeout = timeout
        queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs), execute: timeout)
        connection.send(content: payload, completion: .contentProcessed { [weak self] error in
          guard let self else { return }
          if let error { self.finish(.failure(LingDeviceUdpError.connectionFailed(error.localizedDescription))); return }
          connection.receiveMessage { [weak self] data, _, _, error in
            guard let self else { return }
            if let error { self.finish(.failure(LingDeviceUdpError.connectionFailed(error.localizedDescription))); return }
            guard let data, !data.isEmpty else { self.finish(.failure(LingDeviceUdpError.connectionClosed)); return }
            guard data.count <= Self.maximumResponseBytes else { self.finish(.failure(LingDeviceUdpError.responseTooLarge)); return }
            self.finish(.success(data))
          }
        })
      }
    }
  }

  func close() {
    queue.async { [self] in terminate(LingDeviceUdpError.connectionClosed) }
  }

  private func finish(_ result: Result<Data, Error>) {
    guard let continuation = pending else { return }
    pending = nil
    pendingTimeout?.cancel(); pendingTimeout = nil
    continuation.resume(with: result)
  }

  private func terminate(_ error: Error) {
    guard !closed else { return }
    closed = true
    openTimeout?.cancel(); openTimeout = nil
    opening?.resume(throwing: error); opening = nil
    finish(.failure(error))
    connection.cancel()
  }

  private func requiredInterface(in path: NWPath?) -> NWInterface? {
    guard let path, path.status == .satisfied,
          let requiredInterfaceType,
          path.usesInterfaceType(requiredInterfaceType) else { return nil }
    let matches = path.availableInterfaces.filter { $0.type == requiredInterfaceType }
    guard matches.count == 1 else { return nil }
    return matches[0]
  }

  private static func validateTimeout(_ timeoutMs: Int) throws {
    guard (100...120_000).contains(timeoutMs) else { throw LingDeviceUdpError.invalidTimeout }
  }
}
