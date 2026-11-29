import Foundation
import Testing
@testable import LemuAnalytics

@Suite("Push")
struct PushTests {
    @Test func tokenIsRegisteredWithTheAppAndDevice() throws {
        let env = TestEnv()
        defer { env.cleanup() }
        env.experienceHTTP.responder = { _ in (200, ["ok": true]) }
        let client = env.makeClient()
        client.setPushToken("fcm-token-1")
        #expect(waitUntil { env.experienceHTTP.requests("/api/v1/pixel/push/app/register").count == 1 })
        let body = try #require(env.experienceHTTP.requests("/api/v1/pixel/push/app/register").first?.json)
        #expect(body["writeKey"] as? String == "pk_test_123")
        #expect(body["token"] as? String == "fcm-token-1")
        #expect(body["platform"] as? String == "ios")
        #expect(body["app"] as? String == "com.brand.app")
        #expect(body["enabled"] as? Bool == true)
        #expect((body["anonymousId"] as? String)?.isEmpty == false)

        // Turning notifications off removes the saved token.
        client.setPushToken(nil)
        #expect(waitUntil { env.experienceHTTP.requests("/api/v1/pixel/push/app/register").count == 2 })
        let off = try #require(env.experienceHTTP.requests("/api/v1/pixel/push/app/register").last?.json)
        #expect(off["token"] as? String == "fcm-token-1")
        #expect(off["enabled"] as? Bool == false)
    }

    @Test func nothingIsSentWithoutConsentOrAfterOptOut() {
        let env = TestEnv()
        defer { env.cleanup() }
        let waiting = env.makeClient { $0.requireConsent = true }
        waiting.setPushToken("t")
        waiting.waitForQueue()
        let out = env.makeClient()
        out.optOut()
        out.setPushToken("t")
        out.waitForQueue()
        Thread.sleep(forTimeInterval: 0.2)
        #expect(env.experienceHTTP.requests("/api/v1/pixel/push/app/register").isEmpty)
    }

    @Test func openedReportsTheTapAndReturnsTheLink() throws {
        let env = TestEnv()
        defer { env.cleanup() }
        let client = env.makeClient()
        let data = [
            "lemu": "1", "mid": "42", "sig": "abc", "api": "https://api.lemu.test",
            "url": "https://brand.test/sale",
            "actions": "[{\"action\":\"b0\",\"title\":\"Shop\",\"url\":\"https://brand.test/shop\"}]",
        ]
        #expect(client.trackPushOpened(data, action: nil)?.absoluteString == "https://brand.test/sale")
        #expect(client.trackPushOpened(data, action: "b0")?.absoluteString == "https://brand.test/shop")
        #expect(waitUntil { env.experienceHTTP.requests("/api/v1/pixel/push/event").count == 2 })
        let first = try #require(env.experienceHTTP.requests("/api/v1/pixel/push/event").first?.json)
        #expect(first["mid"] as? Int == 42)
        #expect(first["event"] as? String == "clicked")
        #expect(client.trackPushOpened(["title": "Not ours"], action: nil) == nil)
    }
}
