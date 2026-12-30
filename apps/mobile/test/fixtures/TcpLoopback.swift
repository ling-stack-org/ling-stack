import Foundation

@main struct TcpLoopback {
  static func main() async throws {
    let port = Int(CommandLine.arguments[1])!
    let connection = try LingDeviceTcpConnection(host: "127.0.0.1", port: port)
    try await connection.open(timeoutMs: 500)
    defer { connection.close() }
    try await Task.sleep(nanoseconds: 700_000_000)

    for command: UInt8 in [1, 2] {
      let response = try await connection.request(payload: Data([command]), timeoutMs: 2_000, framing: .idle)
      precondition(response == Data([command, command + 10]))
    }
    let modbus = try await connection.request(payload: Data([3]), timeoutMs: 2_000, framing: .modbusTcp)
    precondition(modbus == Data([0, 3, 0, 0, 0, 3, 1, 3, 0]))

    do {
      _ = try await connection.request(payload: Data([4]), timeoutMs: 150, framing: .idle)
      fatalError("silent peer must time out")
    } catch LingDeviceTcpError.responseTimeout {}
    do {
      _ = try await connection.request(payload: Data([5]), timeoutMs: 500, framing: .idle)
      fatalError("a timed-out request must close its connection")
    } catch LingDeviceTcpError.connectionClosed {}

    let truncated = try LingDeviceTcpConnection(host: "127.0.0.1", port: port)
    try await truncated.open(timeoutMs: 2_000)
    defer { truncated.close() }
    do {
      _ = try await truncated.request(payload: Data([6]), timeoutMs: 2_000, framing: .modbusTcp)
      fatalError("an incomplete MBAP frame must not be returned")
    } catch LingDeviceTcpError.connectionClosed {}
  }
}
