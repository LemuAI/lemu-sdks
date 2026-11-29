package com.lemuai.analytics.core

/**
 * Push notifications (plans/push-notifications.md in the Lemu repo): saves the app's Firebase
 * Cloud Messaging token with Lemu and reports taps on notifications Lemu sent.
 *
 * Nothing is sent while consent is pending or refused, or after `optOut()`. Requests run on
 * [scheduler]; failures are logged, never thrown.
 */
class LemuPush
    @JvmOverloads
    constructor(
        private val client: LemuClient,
        private val storage: Storage,
        private val platform: String = "android",
        private val contextProvider: () -> Map<String, Any?> = { emptyMap() },
        private val http: ExperienceHttp = UrlConnectionExperienceHttp(),
        private val scheduler: TaskScheduler = BackgroundScheduler(),
        logger: LemuLogger = LemuLogger.STDOUT,
    ) {
        private val log: LemuLogger? = if (client.config.debug) logger else null

        /** Saves [token] (or, with null or blank, removes the one saved before). */
        fun setToken(token: String?) {
            if (client.isOptedOut || !client.hasConsent) {
                log?.debug("setPushToken ignored: no consent or opted out")
                return
            }
            val clean = token?.trim().orEmpty()
            scheduler.execute {
                guard {
                    if (clean.isEmpty()) {
                        val previous = storage.getString(KEY_PUSH_TOKEN) ?: return@guard
                        storage.remove(KEY_PUSH_TOKEN)
                        register(previous, enabled = false)
                    } else {
                        storage.putString(KEY_PUSH_TOKEN, clean)
                        register(clean, enabled = true)
                    }
                }
            }
        }

        private fun register(
            token: String,
            enabled: Boolean,
        ) {
            val ctx =
                try {
                    contextProvider()
                } catch (_: Throwable) {
                    emptyMap()
                }
            val body = LinkedHashMap<String, Any?>()
            body["writeKey"] = client.config.writeKey
            body["anonymousId"] = client.anonymousId
            client.userId?.let { body["userId"] = it }
            body["platform"] = platform
            body["token"] = token
            body["enabled"] = enabled
            ((ctx["app"] as? Map<*, *>)?.get("namespace") as? String)?.let { body["app"] = it }
            (ctx["os"] as? Map<*, *>)?.let { os ->
                body["os"] = listOfNotNull(os["name"] as? String, os["version"] as? String).joinToString(" ")
            }
            ((ctx["device"] as? Map<*, *>)?.get("model") as? String)?.let { body["device"] = mapOf("model" to it) }
            post(client.config.apiHost, "/api/v1/pixel/push/app/register", body)
        }

        /**
         * For a notification Lemu sent (data key `lemu` = "1"): reports the tap and returns the link
         * to open (a button's link when [action] is one), or null for other notifications.
         */
        fun opened(
            data: Map<String, String?>,
            action: String? = null,
        ): String? {
            if (data["lemu"] != "1") return null
            val mid = data["mid"]?.toLongOrNull() ?: return null
            val sig = data["sig"] ?: return null
            val host = data["api"]?.takeIf { it.isNotBlank() } ?: client.config.apiHost
            if (!client.isOptedOut) {
                val body = LinkedHashMap<String, Any?>()
                body["mid"] = mid
                body["sig"] = sig
                body["event"] = "clicked"
                if (!action.isNullOrBlank()) body["action"] = action
                scheduler.execute { guard { post(host, "/api/v1/pixel/push/event", body) } }
            }
            if (!action.isNullOrBlank()) {
                val actions = data["actions"]?.let { runCatching { Json.parse(it) }.getOrNull() } as? List<*>
                val match = actions?.firstOrNull { (it as? Map<*, *>)?.get("action") == action } as? Map<*, *>
                (match?.get("url") as? String)?.let { return it }
            }
            return data["url"]
        }

        private fun post(
            host: String,
            path: String,
            body: Map<String, Any?>,
        ) {
            val url = host.trimEnd('/') + path
            log?.debug("POST $url")
            val reply =
                http.post(
                    url,
                    Json.encode(body),
                    mapOf("Content-Type" to "application/json", "User-Agent" to client.config.userAgent),
                )
            if (reply.status !in 200..299) log?.debug("push request answered ${reply.status}")
        }

        private inline fun guard(block: () -> Unit) {
            try {
                block()
            } catch (t: Throwable) {
                try {
                    log?.warn("push request failed", t)
                } catch (_: Throwable) {
                }
            }
        }

        companion object {
            internal const val KEY_PUSH_TOKEN = "pushToken"

            /** Whether a notification's data came from Lemu. */
            @JvmStatic
            fun isLemuPush(data: Map<String, String?>?): Boolean = data?.get("lemu") == "1"
        }
    }
