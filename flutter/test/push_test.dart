// ignore_for_file: avoid_dynamic_calls
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:lemu_analytics/core.dart';

/// Push token registration and taps (plans/push-notifications.md in the Lemu repo).
void main() {
  late List<http.Request> requests;
  late MockClient client;

  setUp(() {
    requests = [];
    client = MockClient((request) async {
      requests.add(request);
      return http.Response('{}', 200);
    });
  });

  Map<String, dynamic> body(http.Request r) =>
      jsonDecode(r.body) as Map<String, dynamic>;

  List<http.Request> at(String path) =>
      requests.where((r) => r.url.path == path).toList();

  LemuCore make({LemuOptions options = const LemuOptions()}) => LemuCore(
        writeKey: 'pk_test_123',
        options: options,
        httpClient: client,
        platformInfo: () async => const LemuPlatformInfo(context: {
          'app': {'namespace': 'com.brand.app'},
          'device': {'model': 'Pixel 8'},
          'os': {'name': 'Android', 'version': '14'},
        }),
      );

  test('the token is registered, then removed', () async {
    final core = make();
    await core.setPushToken('fcm-1', platform: 'android');
    final first = body(at('/api/v1/pixel/push/app/register').single);
    expect(first['token'], 'fcm-1');
    expect(first['platform'], 'android');
    expect(first['app'], 'com.brand.app');
    expect(first['os'], 'Android 14');
    expect(first['device'], {'model': 'Pixel 8'});
    expect(first['enabled'], true);
    expect(first['anonymousId'], isNotEmpty);

    await core.setPushToken(null, platform: 'android');
    final second = body(at('/api/v1/pixel/push/app/register').last);
    expect(second['token'], 'fcm-1');
    expect(second['enabled'], false);
    await core.close();
  });

  test('nothing is sent without consent or after opting out', () async {
    final waiting = make(options: const LemuOptions(requireConsent: true));
    await waiting.setPushToken('t', platform: 'ios');
    final out = make();
    out.optOut();
    await out.setPushToken('t', platform: 'ios');
    expect(at('/api/v1/pixel/push/app/register'), isEmpty);
    await waiting.close();
    await out.close();
  });

  test('a tap is reported and its link returned', () async {
    final core = make();
    final data = {
      'lemu': '1',
      'mid': '42',
      'sig': 'abc',
      'api': 'https://api.lemu.test',
      'url': 'https://brand.test/sale',
      'actions':
          '[{"action":"b0","title":"Shop","url":"https://brand.test/shop"}]',
    };
    expect(core.trackPushOpened(data), 'https://brand.test/sale');
    expect(core.trackPushOpened(data, action: 'b0'), 'https://brand.test/shop');
    expect(core.trackPushOpened({'title': 'Not ours'}), isNull);
    expect(LemuCore.isLemuPush(data), isTrue);
    await core.flush();
    final events = at('/api/v1/pixel/push/event');
    expect(events, hasLength(2));
    expect(events.first.url.host, 'api.lemu.test');
    expect(body(events.first), {'mid': 42, 'sig': 'abc', 'event': 'clicked'});
    expect(body(events.last)['action'], 'b0');
    await core.close();
  });
}
