import Foundation
import Network
import CryptoKit
import Security

enum LingDeviceTcpError: LocalizedError {
  case invalidHost
  case invalidPort
  case invalidTimeout
  case invalidFraming
  case invalidHandle
  case invalidPayload
  case invalidCertificatePin
  case connectionFailed(String)
  case connectionTimeout
  case connectionClosed
  case requestInProgress
  case responseTooLarge
  case responseTimeout
  case wiredInterfaceUnavailable
  case wiredInterfaceChanged

  var errorDescription: String? {
    switch self {
    case .invalidHost: return "invalid_tcp_host"
    case .invalidPort: return "invalid_tcp_port"
    case .invalidTimeout: return "invalid_tcp_timeout"
    case .invalidFraming: return "invalid_tcp_framing"
    case .invalidHandle: return "invalid_tcp_handle"
    case .invalidPayload: return "invalid_tcp_payload"
    case .invalidCertificatePin: return "invalid_tls_certificate_pin"
    case .connectionFailed(let detail): return "tcp_connection_failed: \(detail)"
    case .connectionTimeout: return "tcp_connection_timeout"
    case .connectionClosed: return "tcp_connection_closed"
    case .requestInProgress: return "tcp_request_in_progress"
    case .responseTooLarge: return "tcp_response_too_large"
    case .responseTimeout: return "tcp_response_timeout"
    case .wiredInterfaceUnavailable: return "tcp_wired_interface_unavailable"
    case .wiredInterfaceChanged: return "tcp_wired_interface_changed"
    }
  }
}

enum LingDeviceTcpFraming: String {
  case modbusTcp = "modbus_tcp"
  case idle
}

private final class TcpRequest: @unchecked Sendable {
  let framing: LingDeviceTcpFraming
  let continuation: CheckedContinuation<Data, Error>
  var response = Data()
  var timeout: DispatchWorkItem?
  var idleTimeout: DispatchWorkItem?

  init(framing: LingDeviceTcpFraming, continuation: CheckedContinuation<Data, Error>) {
    self.framing = framing
    self.continuation = continuation
  }
}

final class LingDeviceTcpConnection: @unchecked Sendable {
  static let maximumRequestBytes = 64 * 1024
  private static let maximumFrameBytes = 65_542
  private static let idleCompletionMs = 100
  private let queue: DispatchQueue
  private let connection: NWConnection
  private let requiredInterfaceType: NWInterface.InterfaceType?
  private var boundInterface: NWInterface?
  private var opening: CheckedContinuation<Void, Error>?
  private var openTimeout: DispatchWorkItem?
  private var pending: TcpRequest?
  private var receiving = false
  private var closed = false

  init(host: String, port: Int, requiredInterfaceType: NWInterface.InterfaceType? = nil, tlsCertificateSha256: String? = nil) throws {
    guard !host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      throw LingDeviceTcpError.invalidHost
    }
    guard (1...65_535).contains(port), let nwPort = NWEndpoint.Port(rawValue: UInt16(port)) else {
      throw LingDeviceTcpError.invalidPort
    }
    queue = DispatchQueue(label: "com.lingstack.mobile.device-tcp.\(UUID().uuidString)")
    self.requiredInterfaceType = requiredInterfaceType
    let parameters = try Self.makeParameters(host: host, tlsCertificateSha256: tlsCertificateSha256, queue: queue)
    if let requiredInterfaceType { parameters.requiredInterfaceType = requiredInterfaceType }
    connection = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: parameters)
  }

  private static func makeParameters(host: String, tlsCertificateSha256: String?, queue: DispatchQueue) throws -> NWParameters {
    guard let tlsCertificateSha256 else { return NWParameters.tcp }
    guard isCertificatePin(tlsCertificateSha256) else { throw LingDeviceTcpError.invalidCertificatePin }
    let tls = NWProtocolTLS.Options()
    sec_protocol_options_set_tls_server_name(tls.securityProtocolOptions, host)
    sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, trust, complete in
      let secTrust = sec_trust_copy_ref(trust).takeRetainedValue()
      guard SecTrustEvaluateWithError(secTrust, nil) else {
        complete(false)
        return
      }
      let certificates = (SecTrustCopyCertificateChain(secTrust) as? [SecCertificate]) ?? []
      let matches = certificates.contains { certificate in
        let digest = SHA256.hash(data: SecCertificateCopyData(certificate) as Data)
        return digest.map { String(format: "%02x", $0) }.joined() == tlsCertificateSha256
      }
      complete(matches)
    }, queue)
    return NWParameters(tls: tls, tcp: NWProtocolTCP.Options())
  }

  private static func isCertificatePin(_ value: String) -> Bool {
    value.count == 64 && value.unicodeScalars.allSatisfy { scalar in
      (scalar.value >= 48 && scalar.value <= 57) || (scalar.value >= 97 && scalar.value <= 102)
    }
  }

  func open(timeoutMs: Int) async throws {
    try Self.validateTimeout(timeoutMs)
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      queue.async { [self] in
        guard !self.closed else { continuation.resume(throwing: LingDeviceTcpError.connectionClosed); return }
        self.opening = continuation
        if self.requiredInterfaceType != nil {
          self.connection.pathUpdateHandler = { [weak self] path in
            guard let self else { return }
            self.queue.async {
              guard !self.closed else { return }
              guard let current = self.requiredInterface(in: path) else {
                if self.boundInterface != nil { self.terminate(LingDeviceTcpError.wiredInterfaceUnavailable) }
                return
              }
              if let bound = self.boundInterface, current != bound {
                self.terminate(LingDeviceTcpError.wiredInterfaceChanged)
              }
            }
          }
        }
        self.connection.stateUpdateHandler = { [weak self] state in
          guard let self else { return }
          switch state {
          case .ready:
            if let requiredInterfaceType = self.requiredInterfaceType {
              guard let current = self.requiredInterface(in: self.connection.currentPath), current.type == requiredInterfaceType else {
                self.terminate(LingDeviceTcpError.wiredInterfaceUnavailable)
                return
              }
              self.boundInterface = current
            }
            self.openTimeout?.cancel()
            self.openTimeout = nil
            self.opening?.resume()
            self.opening = nil
          case .failed(let error): self.terminate(LingDeviceTcpError.connectionFailed(error.localizedDescription))
          case .cancelled: self.terminate(LingDeviceTcpError.connectionClosed)
          default: break
          }
        }
        let timeout = DispatchWorkItem { [weak self] in
          guard let self, self.opening != nil else { return }
          self.terminate(LingDeviceTcpError.connectionTimeout)
        }
        self.openTimeout = timeout
        self.queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs), execute: timeout)
        self.connection.start(queue: self.queue)
      }
    }
  }

  func request(payload: Data, timeoutMs: Int, framing: LingDeviceTcpFraming) async throws -> Data {
    try Self.validateTimeout(timeoutMs)
    guard !payload.isEmpty, payload.count <= Self.maximumRequestBytes else { throw LingDeviceTcpError.invalidPayload }
    return try await withCheckedThrowingContinuation { continuation in
      queue.async { [self] in
        guard !self.closed else { continuation.resume(throwing: LingDeviceTcpError.connectionClosed); return }
        if self.requiredInterfaceType != nil {
          guard let current = self.requiredInterface(in: self.connection.currentPath) else {
            self.terminate(LingDeviceTcpError.wiredInterfaceUnavailable)
            continuation.resume(throwing: LingDeviceTcpError.wiredInterfaceUnavailable)
            return
          }
          if current != self.boundInterface {
            self.terminate(LingDeviceTcpError.wiredInterfaceChanged)
            continuation.resume(throwing: LingDeviceTcpError.wiredInterfaceChanged)
            return
          }
        }
        guard self.pending == nil else { continuation.resume(throwing: LingDeviceTcpError.requestInProgress); return }
        let request = TcpRequest(framing: framing, continuation: continuation)
        self.pending = request
        let timeout = DispatchWorkItem { [weak self, weak request] in
          guard let self, let request, self.pending === request else { return }
          self.terminate(LingDeviceTcpError.responseTimeout)
        }
        request.timeout = timeout
        self.queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs), execute: timeout)
        self.connection.send(content: payload, completion: .contentProcessed { [weak self, weak request] error in
          guard let self, let request, self.pending === request else { return }
          if let error { self.terminate(LingDeviceTcpError.connectionFailed(error.localizedDescription)); return }
          self.receiveNext()
        })
      }
    }
  }

  // An idle delimiter can fire with a receive still outstanding. That receive belongs
  // to the connection and delivers to the request active when its bytes arrive.
  private func receiveNext() {
    guard !closed, !receiving, pending != nil else { return }
    receiving = true
    connection.receive(minimumIncompleteLength: 1, maximumLength: Self.maximumFrameBytes) { [weak self] data, _, eof, error in
      guard let self, !self.closed else { return }
      self.receiving = false
      if let error { self.terminate(LingDeviceTcpError.connectionFailed(error.localizedDescription)); return }
      if let bytes = data, !bytes.isEmpty {
        guard let request = self.pending else { self.terminate(LingDeviceTcpError.invalidFraming); return }
        request.response.append(bytes)
        guard request.response.count <= Self.maximumFrameBytes else { self.terminate(LingDeviceTcpError.responseTooLarge); return }
        switch request.framing {
        case .modbusTcp:
          if request.response.count >= 6 {
            let prefix = request.response.prefix(6)
            let length = Int(prefix[4]) << 8 | Int(prefix[5])
            let frameBytes = 6 + length
            guard prefix[2] == 0, prefix[3] == 0, length >= 2, request.response.count <= frameBytes else {
              self.terminate(LingDeviceTcpError.invalidFraming)
              return
            }
            if request.response.count == frameBytes { self.finish(.success(request.response)) }
          }
        case .idle:
          request.idleTimeout?.cancel()
          if eof {
            self.finish(.success(request.response))
          } else {
            let idle = DispatchWorkItem { [weak self, weak request] in
              guard let self, let request, self.pending === request else { return }
              self.finish(.success(request.response))
            }
            request.idleTimeout = idle
            self.queue.asyncAfter(deadline: .now() + .milliseconds(Self.idleCompletionMs), execute: idle)
          }
        }
      }
      if eof {
        if let request = self.pending, request.framing == .idle, !request.response.isEmpty {
          self.finish(.success(request.response))
        }
        self.terminate(LingDeviceTcpError.connectionClosed)
      } else {
        self.receiveNext()
      }
    }
  }

  private func finish(_ result: Result<Data, Error>) {
    guard let request = pending else { return }
    pending = nil
    request.timeout?.cancel()
    request.idleTimeout?.cancel()
    request.continuation.resume(with: result)
  }

  func close() {
    queue.async { self.terminate(LingDeviceTcpError.connectionClosed) }
  }

  private func terminate(_ error: Error) {
    guard !closed else { return }
    closed = true
    openTimeout?.cancel()
    openTimeout = nil
    opening?.resume(throwing: error)
    opening = nil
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
    guard (100...120_000).contains(timeoutMs) else { throw LingDeviceTcpError.invalidTimeout }
  }
}
