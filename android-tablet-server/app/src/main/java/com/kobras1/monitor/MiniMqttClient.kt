package com.kobras1.monitor

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.OutputStream
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket

class MiniMqttClient(
    private val host: String,
    private val port: Int,
    private val sslContext: SSLContext,
    private val clientId: String,
    private val username: String,
    private val password: String,
    private val onMessage: (topic: String, payload: String) -> Unit,
    private val onDisconnect: (error: String?) -> Unit
) {
    @Volatile
    private var closed = false
    private var socket: SSLSocket? = null
    private var out: OutputStream? = null
    private var pinger: ScheduledExecutorService? = null
    private val writeLock = Any()
    private var nextPacketId = 1

    fun connectAndLoop() {
        val rawSocket = sslContext.socketFactory.createSocket() as SSLSocket
        rawSocket.tcpNoDelay = true
        rawSocket.connect(InetSocketAddress(host, port), 8000)
        rawSocket.soTimeout = 45000
        rawSocket.startHandshake()

        socket = rawSocket
        val input = BufferedInputStream(rawSocket.inputStream, 16384)
        out = rawSocket.outputStream

        sendConnectPacket()
        val connack = readPacket(input)
        val type = (connack.first shr 4) and 0x0f
        if (type != 2 || connack.second.size < 2 || connack.second[1].toInt() != 0) {
            val code = if (connack.second.size >= 2) connack.second[1].toInt() else -1
            throw IllegalStateException("MQTT CONNACK error code: $code")
        }

        pinger = Executors.newSingleThreadScheduledExecutor()
        pinger?.scheduleAtFixedRate({
            try {
                sendRaw(byteArrayOf(0xC0.toByte(), 0x00))
            } catch (_: Exception) {
                close()
            }
        }, 20, 20, TimeUnit.SECONDS)

        var disconnectReason: String? = null
        try {
            while (!closed) {
                val pkt = readPacket(input)
                val pktType = (pkt.first shr 4) and 0x0f
                val flags = pkt.first and 0x0f
                val body = pkt.second
                if (pktType == 3) {
                    handlePublish(flags, body)
                }
            }
        } catch (e: Exception) {
            if (!closed) {
                disconnectReason = e.message ?: "Conexión MQTT cerrada"
            }
        } finally {
            closeInternal()
            onDisconnect(disconnectReason)
        }
    }

    fun subscribe(topic: String) {
        val pid = synchronized(writeLock) {
            val id = nextPacketId
            nextPacketId = if (nextPacketId >= 65535) 1 else nextPacketId + 1
            id
        }
        val payload = ByteArrayOutputStream()
        payload.write((pid shr 8) and 0xff)
        payload.write(pid and 0xff)
        writeUtf8(payload, topic)
        payload.write(0) // QoS 0
        sendPacket(0x82, payload.toByteArray())
    }

    fun publish(topic: String, message: String) {
        val payload = ByteArrayOutputStream()
        writeUtf8(payload, topic)
        payload.write(message.toByteArray(Charsets.UTF_8))
        sendPacket(0x30, payload.toByteArray())
    }

    private fun sendConnectPacket() {
        val payload = ByteArrayOutputStream()
        writeUtf8(payload, "MQTT")
        payload.write(4) // MQTT 3.1.1
        payload.write(0xC2) // username + password + cleanSession
        payload.write(0) // keepalive MSB
        payload.write(30) // keepalive LSB = 30s
        writeUtf8(payload, clientId)
        writeUtf8(payload, username)
        writeUtf8(payload, password)
        sendPacket(0x10, payload.toByteArray())
    }

    private fun handlePublish(flags: Int, body: ByteArray) {
        if (body.size < 2) return
        val topicLen = ((body[0].toInt() and 0xff) shl 8) or (body[1].toInt() and 0xff)
        var offset = 2
        if (offset + topicLen > body.size) return
        val topic = String(body, offset, topicLen, Charsets.UTF_8)
        offset += topicLen

        val qos = (flags shr 1) and 0x03
        if (qos > 0) {
            if (offset + 2 > body.size) return
            val pidHi = body[offset]
            val pidLo = body[offset + 1]
            offset += 2
            if (qos == 1) {
                try {
                    sendRaw(byteArrayOf(0x40, 0x02, pidHi, pidLo))
                } catch (_: Exception) {
                }
            }
        }

        val payloadStr = if (offset < body.size) {
            String(body, offset, body.size - offset, Charsets.UTF_8)
        } else {
            ""
        }
        onMessage(topic, payloadStr)
    }

    private fun sendPacket(headerByte: Int, body: ByteArray) {
        val outBuf = ByteArrayOutputStream(body.size + 5)
        outBuf.write(headerByte)
        var rem = body.size
        do {
            var digit = rem % 128
            rem /= 128
            if (rem > 0) digit = digit or 0x80
            outBuf.write(digit)
        } while (rem > 0)
        outBuf.write(body)
        sendRaw(outBuf.toByteArray())
    }

    private fun sendRaw(bytes: ByteArray) {
        synchronized(writeLock) {
            val os = out ?: throw IllegalStateException("Socket cerrado")
            os.write(bytes)
            os.flush()
        }
    }

    private fun writeUtf8(stream: ByteArrayOutputStream, text: String) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        stream.write((bytes.size shr 8) and 0xff)
        stream.write(bytes.size and 0xff)
        stream.write(bytes)
    }

    private fun readPacket(input: BufferedInputStream): Pair<Int, ByteArray> {
        val header = input.read()
        if (header < 0) throw EOFException("Stream MQTT cerrado")

        var mult = 1
        var len = 0
        while (true) {
            val b = input.read()
            if (b < 0) throw EOFException("Stream MQTT truncado")
            len += (b and 0x7f) * mult
            mult *= 128
            if ((b and 0x80) == 0) break
        }

        val body = ByteArray(len)
        var read = 0
        while (read < len) {
            val n = input.read(body, read, len - read)
            if (n < 0) throw EOFException("Cuerpo MQTT truncado")
            read += n
        }
        return header to body
    }

    fun close() {
        closed = true
        closeInternal()
    }

    private fun closeInternal() {
        pinger?.shutdownNow()
        pinger = null
        try {
            socket?.close()
        } catch (_: Exception) {
        }
        socket = null
        out = null
    }
}
