package com.kobras1.monitor

import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

class FlvRelayManager(
    private val anycubicManager: AnycubicLanManager
) {
    private class RelayClient {
        val queue = LinkedBlockingQueue<ByteArray>(300)
        @Volatile
        var initialized = false
        @Volatile
        var waitingForKeyframe = true
        @Volatile
        var closed = false
    }

    private val clients = CopyOnWriteArrayList<RelayClient>()
    private val scheduler: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    private val upstreamLock = Any()
    private val headerLock = Any()

    @Volatile
    private var upstreamRunning = false
    @Volatile
    private var upstreamConn: HttpURLConnection? = null
    private var idleFuture: ScheduledFuture<*>? = null
    @Volatile
    private var retryCount = 0

    @Volatile
    private var flvHeader: ByteArray? = null
    @Volatile
    private var scriptTag: ByteArray? = null
    @Volatile
    private var avcSeqHeaderTag: ByteArray? = null

    fun serveClient(out: OutputStream) {
        synchronized(upstreamLock) {
            idleFuture?.cancel(false)
            idleFuture = null
        }

        val bos = BufferedOutputStream(out, 32768)
        val header = buildString {
            append("HTTP/1.1 200 OK\r\n")
            append("Content-Type: video/x-flv\r\n")
            append("Cache-Control: no-store, no-cache, must-revalidate\r\n")
            append("Connection: close\r\n")
            append("Access-Control-Allow-Origin: *\r\n\r\n")
        }
        bos.write(header.toByteArray(Charsets.US_ASCII))
        bos.flush()

        val client = RelayClient()
        clients.add(client)
        ensureUpstreamStarted()

        try {
            val waitStart = System.currentTimeMillis()
            while (!client.closed && System.currentTimeMillis() - waitStart < 10_000L) {
                var ready = false
                synchronized(headerLock) {
                    val hdr = flvHeader
                    if (hdr != null) {
                        bos.write(hdr)
                        scriptTag?.let { bos.write(it) }
                        avcSeqHeaderTag?.let { bos.write(it) }
                        client.initialized = true
                        ready = true
                    }
                }
                if (ready) {
                    bos.flush()
                    break
                }
                if (!upstreamRunning && retryCount > 6) {
                    break
                }
                Thread.sleep(50)
            }

            if (!client.initialized) {
                return
            }

            val batch = ArrayList<ByteArray>(24)
            while (!client.closed) {
                val first = client.queue.poll(10, TimeUnit.SECONDS)
                if (first != null) {
                    bos.write(first)
                    batch.clear()
                    client.queue.drainTo(batch, 24)
                    for (tag in batch) {
                        bos.write(tag)
                    }
                    bos.flush()
                } else if (!upstreamRunning && client.queue.isEmpty()) {
                    break
                }
            }
        } catch (_: Exception) {
        } finally {
            client.closed = true
            clients.remove(client)
            if (clients.isEmpty()) {
                scheduleIdleStop()
            }
        }
    }

    private fun scheduleIdleStop() {
        synchronized(upstreamLock) {
            idleFuture?.cancel(false)
            idleFuture = scheduler.schedule({
                if (clients.isEmpty()) {
                    stopUpstream()
                }
            }, 15, TimeUnit.SECONDS)
        }
    }

    fun resetUpstream() {
        stopUpstream()
        if (clients.isNotEmpty()) {
            retryCount = 0
            ensureUpstreamStarted()
        }
    }

    fun stopUpstream() {
        synchronized(upstreamLock) {
            idleFuture?.cancel(false)
            idleFuture = null
            upstreamRunning = false
            try {
                upstreamConn?.disconnect()
            } catch (_: Exception) {
            }
            upstreamConn = null
        }
        synchronized(headerLock) {
            flvHeader = null
            scriptTag = null
            avcSeqHeaderTag = null
        }
    }

    private fun ensureUpstreamStarted() {
        synchronized(upstreamLock) {
            if (upstreamRunning || clients.isEmpty()) return
            upstreamRunning = true
            retryCount = 0
            Thread({ runUpstreamLoop() }, "FlvRelayUpstream").start()
        }
    }

    private fun runUpstreamLoop() {
        while (upstreamRunning && clients.isNotEmpty()) {
            try {
                try {
                    anycubicManager.startVideoCapture()
                } catch (_: Exception) {
                }
                Thread.sleep(250)
                if (!upstreamRunning || clients.isEmpty()) break

                val url = URL("http://${anycubicManager.printerIp}:18088/flv")
                val conn = url.openConnection() as HttpURLConnection
                conn.connectTimeout = 2500
                conn.readTimeout = 12000
                upstreamConn = conn

                if (conn.responseCode != 200) {
                    throw IllegalStateException("FLV HTTP ${conn.responseCode}")
                }
                retryCount = 0

                val input = conn.inputStream
                val buf = ByteArray(16384)
                val parseBuf = ByteArrayOutputStream()
                var headerParsed = false
                var lastKeepAliveMs = System.currentTimeMillis()

                while (upstreamRunning && clients.isNotEmpty()) {
                    val now = System.currentTimeMillis()
                    if (now - lastKeepAliveMs >= 45_000L) {
                        lastKeepAliveMs = now
                        try {
                            anycubicManager.startVideoCapture()
                        } catch (_: Exception) {
                        }
                    }

                    val n = input.read(buf)
                    if (n <= 0) break
                    parseBuf.write(buf, 0, n)
                    var data = parseBuf.toByteArray()

                    if (!headerParsed) {
                        if (data.size < 13) continue
                        if (data[0].toInt() != 'F'.code || data[1].toInt() != 'L'.code || data[2].toInt() != 'V'.code) {
                            throw IllegalStateException("Cabecera FLV no válida")
                        }
                        val hdr = data.copyOfRange(0, 13)
                        synchronized(headerLock) {
                            flvHeader = hdr
                        }
                        headerParsed = true
                        val rem = data.copyOfRange(13, data.size)
                        parseBuf.reset()
                        parseBuf.write(rem)
                        data = rem
                    }

                    var offset = 0
                    while (data.size - offset >= 15) {
                        val tagType = data[offset].toInt() and 0xff
                        val dataSize = ((data[offset + 1].toInt() and 0xff) shl 16) or
                            ((data[offset + 2].toInt() and 0xff) shl 8) or
                            (data[offset + 3].toInt() and 0xff)
                        val totalTagLen = 11 + dataSize + 4
                        if (data.size - offset < totalTagLen) break

                        val tag = data.copyOfRange(offset, offset + totalTagLen)
                        offset += totalTagLen

                        val isVideo = tagType == 9
                        val frameType = if (isVideo) (tag[11].toInt() shr 4) and 0x0f else 0
                        val codecId = if (isVideo) tag[11].toInt() and 0x0f else 0
                        val avcPacketType = if (isVideo && codecId == 7) tag[12].toInt() and 0xff else -1
                        val isSequenceHeader = tagType == 18 || (isVideo && avcPacketType == 0)

                        synchronized(headerLock) {
                            if (tagType == 18) {
                                scriptTag = tag
                            }
                            if (isVideo && avcPacketType == 0) {
                                avcSeqHeaderTag = tag
                            }

                            for (c in clients) {
                                if (!c.initialized || c.closed) continue
                                if (c.waitingForKeyframe) {
                                    if (isSequenceHeader || (isVideo && frameType == 1)) {
                                        if (isVideo && frameType == 1 && avcPacketType != 0) {
                                            c.waitingForKeyframe = false
                                        }
                                        enqueueChunk(c, tag, isSequenceHeader)
                                    }
                                } else {
                                    enqueueChunk(c, tag, isSequenceHeader)
                                }
                            }
                        }
                    }

                    if (offset > 0) {
                        val left = data.copyOfRange(offset, data.size)
                        parseBuf.reset()
                        parseBuf.write(left)
                    }
                }
            } catch (_: Exception) {
            } finally {
                try {
                    upstreamConn?.disconnect()
                } catch (_: Exception) {
                }
                upstreamConn = null
                synchronized(headerLock) {
                    flvHeader = null
                    scriptTag = null
                    avcSeqHeaderTag = null
                }
            }

            if (!upstreamRunning || clients.isEmpty()) break
            retryCount += 1
            if (retryCount > 6) {
                for (c in clients) {
                    c.closed = true
                }
                clients.clear()
                break
            }
            if (retryCount == 2 || retryCount == 4) {
                try {
                    anycubicManager.startVideoCapture()
                } catch (_: Exception) {
                }
            }
            try {
                Thread.sleep(600)
            } catch (_: InterruptedException) {
                break
            }
        }
        upstreamRunning = false
    }

    private fun enqueueChunk(client: RelayClient, chunk: ByteArray, isSequenceHeader: Boolean) {
        if (!client.queue.offer(chunk)) {
            client.queue.clear()
            client.waitingForKeyframe = true
            if (isSequenceHeader) {
                client.queue.offer(chunk)
            }
        }
    }

    fun dispose() {
        stopUpstream()
        scheduler.shutdownNow()
    }
}
