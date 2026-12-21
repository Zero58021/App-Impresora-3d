package com.kobras1.monitor

import android.util.Base64
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.security.KeyFactory
import java.security.KeyStore
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.PKCS8EncodedKeySpec
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

object PemTlsHelper {
    private val RSA_ALG_ID = byteArrayOf(
        0x30, 0x0d,
        0x06, 0x09, 0x2a, 0x86.toByte(), 0x48, 0x86.toByte(), 0xf7.toByte(), 0x0d, 0x01, 0x01, 0x01,
        0x05, 0x00
    )

    private fun extractPemDer(pem: String): ByteArray {
        val cleaned = pem
            .replace(Regex("-----BEGIN [^-]+-----"), "")
            .replace(Regex("-----END [^-]+-----"), "")
            .replace(Regex("\\s+"), "")
        return Base64.decode(cleaned, Base64.DEFAULT)
    }

    private fun derLength(len: Int): ByteArray {
        return when {
            len < 128 -> byteArrayOf(len.toByte())
            len < 256 -> byteArrayOf(0x81.toByte(), len.toByte())
            else -> byteArrayOf(0x82.toByte(), (len shr 8).toByte(), (len and 0xff).toByte())
        }
    }

    private fun wrapPkcs1ToPkcs8(pkcs1: ByteArray): ByteArray {
        val inner = ByteArrayOutputStream()
        // INTEGER 0 (version)
        inner.write(byteArrayOf(0x02, 0x01, 0x00))
        // AlgorithmIdentifier (rsaEncryption, NULL)
        inner.write(RSA_ALG_ID)
        // OCTET STRING containing PKCS#1 private key
        inner.write(0x04)
        inner.write(derLength(pkcs1.size))
        inner.write(pkcs1)

        val body = inner.toByteArray()
        val seq = ByteArrayOutputStream()
        seq.write(0x30)
        seq.write(derLength(body.size))
        seq.write(body)
        return seq.toByteArray()
    }

    fun buildSslContext(certPem: String, keyPem: String): SSLContext {
        val certDer = extractPemDer(certPem)
        val cf = CertificateFactory.getInstance("X.509")
        val cert = cf.generateCertificate(ByteArrayInputStream(certDer)) as X509Certificate

        val rawKeyDer = extractPemDer(keyPem)
        val pkcs8Der = if (keyPem.contains("BEGIN RSA PRIVATE KEY")) {
            wrapPkcs1ToPkcs8(rawKeyDer)
        } else {
            rawKeyDer
        }
        val privateKey: PrivateKey = KeyFactory.getInstance("RSA")
            .generatePrivate(PKCS8EncodedKeySpec(pkcs8Der))

        val keyStore = KeyStore.getInstance(KeyStore.getDefaultType())
        keyStore.load(null, null)
        keyStore.setKeyEntry("client", privateKey, CharArray(0), arrayOf(cert))

        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        kmf.init(keyStore, CharArray(0))

        val trustAll = arrayOf<TrustManager>(object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>?, authType: String?) {}
            override fun checkServerTrusted(chain: Array<X509Certificate>?, authType: String?) {}
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        })

        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(kmf.keyManagers, trustAll, SecureRandom())
        return sslContext
    }
}
