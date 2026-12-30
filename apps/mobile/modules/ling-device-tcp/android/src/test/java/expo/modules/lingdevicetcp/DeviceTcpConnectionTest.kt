package expo.modules.lingdevicetcp

import expo.modules.lingdevicetcp.LingDeviceTcpModule.DeviceTcpConnection
import expo.modules.lingdevicetcp.LingDeviceTcpModule.ResponseFraming.IDLE
import expo.modules.lingdevicetcp.LingDeviceTcpModule.ResponseFraming.MODBUS_TCP
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceTcpConnectionTest {
  private val request = byteArrayOf(1)
  private val frame = byteArrayOf(0, 1, 0, 0, 0, 5, 1, 3, 2, 0, 42)

  @Test
  fun modbusWaitsForTheDeclaredLengthAcrossIdleGapsAndReusesTheConnection() = withPeer { connection, peer ->
    val server = FutureTask {
      assertEquals(1, peer.getInputStream().read())
      peer.getOutputStream().write(frame, 0, 4)
      Thread.sleep(200)
      peer.getOutputStream().write(frame, 4, frame.size - 4)
      assertEquals(2, peer.getInputStream().read())
      peer.getOutputStream().write(frame)
    }
    Thread(server).start()
    assertArrayEquals(frame, connection.exchange(request, 2_000, MODBUS_TCP))
    assertArrayEquals(frame, connection.exchange(byteArrayOf(2), 2_000, MODBUS_TCP))
    server.get(3, TimeUnit.SECONDS)
  }

  @Test
  fun truncatedModbusEofClosesTheConnection() = withPeer { connection, peer ->
    peer.getOutputStream().write(frame, 0, frame.size - 1)
    peer.shutdownOutput()
    val failure = assertThrows(IllegalStateException::class.java) { connection.exchange(request, 500, MODBUS_TCP) }
    assertEquals("tcp_exchange_failed", failure.message)
    assertClosed(connection)
  }

  @Test
  fun invalidModbusHeadersAreRejectedWithoutWaitingForMoreBytes() {
    for (header in listOf(
      byteArrayOf(0, 1, 0, 1, 0, 5),
      byteArrayOf(0, 1, 0, 0, 0, 1),
      byteArrayOf(0, 1, 0, 0, 0, -1),
    )) {
      withPeer { connection, peer ->
        peer.getOutputStream().write(header)
        val failure = assertThrows(IllegalStateException::class.java) { connection.exchange(request, 500, MODBUS_TCP) }
        assertEquals("tcp_exchange_failed", failure.message)
        assertClosed(connection)
      }
    }
  }

  @Test
  fun modbusRejectsExtraBytesInOneRead() {
    // TCP can split a write arbitrarily. Supply one deterministic read for this boundary.
    val socket = object : Socket() {
      override fun isConnected() = true
      override fun getInputStream() = (frame + frame).inputStream()
      override fun getOutputStream() = ByteArrayOutputStream()
      override fun setSoTimeout(timeout: Int) = Unit
    }
    socket.use {
      val connection = DeviceTcpConnection(socket, null, null)
      val failure = assertThrows(IllegalStateException::class.java) { connection.exchange(request, 500, MODBUS_TCP) }
      assertEquals("tcp_exchange_failed", failure.message)
      assertClosed(connection)
    }
  }

  @Test
  fun partialModbusTimeoutPreventsReuse() = withPeer { connection, peer ->
    peer.getOutputStream().write(frame, 0, 7)
    val failure = assertThrows(IllegalStateException::class.java) { connection.exchange(request, 150, MODBUS_TCP) }
    assertEquals("tcp_response_timeout", failure.message)
    assertTrue(failure.cause is SocketTimeoutException)
    assertClosed(connection)
    assertEquals(1, peer.getInputStream().read())
    assertEquals(-1, peer.getInputStream().read())
  }

  @Test
  fun idleCompletionPermitsReuseButFinalEofDoesNot() = withPeer { connection, peer ->
    peer.getOutputStream().write(byteArrayOf(2, 3))
    assertArrayEquals(byteArrayOf(2, 3), connection.exchange(request, 1_000, IDLE))
    peer.getOutputStream().write(byteArrayOf(4))
    peer.shutdownOutput()
    assertArrayEquals(byteArrayOf(4), connection.exchange(request, 1_000, IDLE))
    assertClosed(connection)
  }

  @Test
  fun deadlineBeforeIdleGapDoesNotReturnPartialData() = withPeer { connection, peer ->
    peer.getOutputStream().write(byteArrayOf(2))
    val failure = assertThrows(IllegalStateException::class.java) { connection.exchange(request, 50, IDLE) }
    assertEquals("tcp_response_timeout", failure.message)
    assertClosed(connection)
  }

  private fun assertClosed(connection: DeviceTcpConnection) {
    val failure = assertThrows(IllegalStateException::class.java) { connection.exchange(request, 100, IDLE) }
    assertEquals("tcp_connection_closed", failure.message)
  }

  private fun withPeer(block: (DeviceTcpConnection, Socket) -> Unit) {
    val address = InetAddress.getByName("127.0.0.1")
    ServerSocket(0, 1, address).use { listener ->
      Socket(address, listener.localPort).use { client ->
        listener.accept().use { peer ->
          peer.soTimeout = 3_000
          block(DeviceTcpConnection(client, null, null), peer)
        }
      }
    }
  }
}
