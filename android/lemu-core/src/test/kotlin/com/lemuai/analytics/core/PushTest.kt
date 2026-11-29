package com.lemuai.analytics.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Push token registration and taps (plans/push-notifications.md in the Lemu repo). */
@Suppress("UNCHECKED_CAST")
class PushTest {
    private class RecordingHttp : ExperienceHttp {
        val posts = ArrayList<Pair<String, Map<String, Any?>>>()

        override fun get(
            url: String,
            headers: Map<String, String>,
        ) = ExperienceHttpReply(404, null)

        override fun post(
            url: String,
            body: String,
            headers: Map<String, String>,
        ): ExperienceHttpReply {
            posts.add(url to (Json.parse(body) as Map<String, Any?>))
            return ExperienceHttpReply(200, "{}")
        }
    }

    private val h = Harness()
    private val http = RecordingHttp()

    @After fun tearDown() = h.close()

    private fun push(client: LemuClient) =
        LemuPush(
            client = client,
            storage = h.storage,
            contextProvider = { mapOf("app" to mapOf("namespace" to "com.brand.app"), "device" to mapOf("model" to "Pixel 8")) },
            http = http,
            scheduler = h.scheduler,
            logger = h.logger,
        )

    @Test fun token_is_registered_then_removed() {
        val p = push(h.client())
        p.setToken("fcm-1")
        assertEquals(1, http.posts.size)
        val (url, body) = http.posts[0]
        assertTrue(url.endsWith("/api/v1/pixel/push/app/register"))
        assertEquals("pk_test_123", body["writeKey"])
        assertEquals("fcm-1", body["token"])
        assertEquals("android", body["platform"])
        assertEquals("com.brand.app", body["app"])
        assertEquals(true, body["enabled"])
        assertEquals("Pixel 8", (body["device"] as Map<String, Any?>)["model"])

        p.setToken(null)
        assertEquals(2, http.posts.size)
        assertEquals("fcm-1", http.posts[1].second["token"])
        assertEquals(false, http.posts[1].second["enabled"])
    }

    @Test fun nothing_without_consent_or_after_opt_out() {
        push(h.client(requireConsent = true)).setToken("t")
        val out = h.client()
        out.optOut()
        push(out).setToken("t")
        assertTrue(http.posts.isEmpty())
    }

    @Test fun opened_reports_the_tap_and_returns_the_link() {
        val p = push(h.client())
        val data =
            mapOf(
                "lemu" to "1",
                "mid" to "42",
                "sig" to "abc",
                "api" to "https://api.lemu.test",
                "url" to "https://brand.test/sale",
                "actions" to """[{"action":"b0","title":"Shop","url":"https://brand.test/shop"}]""",
            )
        assertEquals("https://brand.test/sale", p.opened(data))
        assertEquals("https://brand.test/shop", p.opened(data, "b0"))
        assertEquals(2, http.posts.size)
        assertEquals("https://api.lemu.test/api/v1/pixel/push/event", http.posts[0].first)
        assertEquals(42L, (http.posts[0].second["mid"] as Number).toLong())
        assertEquals("clicked", http.posts[0].second["event"])
        assertEquals("b0", http.posts[1].second["action"])
        assertNull(p.opened(mapOf("title" to "Not ours")))
        assertTrue(LemuPush.isLemuPush(data))
    }
}
