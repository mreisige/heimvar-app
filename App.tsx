import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';
// Die Typen von react-native-webview passen noch nicht ganz zu React 19, deshalb hier lose typisiert.
const WebView = RNWebView as unknown as React.ComponentType<any>;
type WebView = RNWebView;
import * as SplashScreen from 'expo-splash-screen';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import * as Haptics from 'expo-haptics';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { useShareIntent } from 'expo-share-intent';

SplashScreen.preventAutoHideAsync().catch(() => {});
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });

const STARTS = ['https://heimvar.de/?app=ios', 'https://heimvar.netlify.app/?app=ios'];
const HOSTS = ['heimvar.de', 'www.heimvar.de', 'heimvar.netlify.app', 'xdztrqhzbuvdvmqvfzha.supabase.co'];
const LOCK_KEY = 'heimvar_faceid';
const GRUEN = '#a63a1f';
const BG = '#ffffff';

// Wird vor dem Laden der Seite eingespielt: HEIMVAR weiß dann, dass es in der App läuft.
const BRIDGE = `
window.HEIMVAR_APP={platform:'${Platform.OS}',version:'1.0.2',apple:${Platform.OS === 'ios'},push:true};
true;`;

type Msg =
  | { t: 'save' | 'share'; name: string; mime: string; b64: string }
  | { t: 'print'; html: string }
  | { t: 'open'; url: string }
  | { t: 'lock'; on: boolean }
  | { t: 'haptic' }
  | { t: 'push' }
  | { t: 'apple' }
  | { t: 'termine'; items: { id: string; titel: string; text: string; at: string; go?: string }[] }
  | { t: 'ready' };

export default function App() {
  const web = useRef<WebView>(null);
  const [locked, setLocked] = useState(false);
  const [lockOn, setLockOn] = useState(false);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [startIdx, setStartIdx] = useState(0);
  const [webReady, setWebReady] = useState(false);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();

  // Teilen-Menü: Fotos und PDFs, die aus anderen Apps an HEIMVAR geteilt werden, an die Web-App weitergeben
  useEffect(() => {
    if (!hasShareIntent || !webReady) return;
    const files = (shareIntent?.files || []).slice(0, 5);
    (async () => {
      const out: { name: string; mime: string; b64: string }[] = [];
      for (const f of files) {
        if ((f.size || 0) > 15 * 1024 * 1024) continue;
        try {
          const b64 = await FS.readAsStringAsync(f.path, { encoding: FS.EncodingType.Base64 });
          out.push({ name: f.fileName || 'datei', mime: f.mimeType || 'application/octet-stream', b64 });
        } catch { /* Datei nicht lesbar */ }
      }
      if (out.length) send({ t: 'teilen', files: out });
      resetShareIntent();
    })();
  }, [hasShareIntent, webReady]);
  const bg = useRef(0);

  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'HEIMVAR entsperren', cancelLabel: 'Abbrechen', fallbackLabel: 'Code eingeben' });
    if (r.success) setLocked(false);
  }, []);

  useEffect(() => {
    (async () => {
      const on = (await SecureStore.getItemAsync(LOCK_KEY)) === '1';
      setLockOn(on);
      if (on) { setLocked(true); unlock(); }
      const n = await Network.getNetworkStateAsync();
      setOffline(n.isConnected === false);
    })();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') bg.current = Date.now();
      if (s === 'active' && lockOn && bg.current && Date.now() - bg.current > 5 * 60 * 1000) { setLocked(true); unlock(); }
    });
    return () => sub.remove();
  }, [lockOn, unlock]);

  useEffect(() => {
    const go = (r: Notifications.NotificationResponse | null) => {
      const g = (r?.notification.request.content.data as any)?.go;
      if (g && /^#?[a-z0-9_-]+$/i.test(g)) web.current?.injectJavaScript(`location.hash=${JSON.stringify(g.startsWith('#') ? g : '#' + g)};true;`);
    };
    Notifications.getLastNotificationResponseAsync().then((r) => setTimeout(() => go(r), 2500)).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(go);
    return () => sub.remove();
  }, []);

  const send = (o: unknown) => web.current?.injectJavaScript(`window.heimvarFromNative&&window.heimvarFromNative(${JSON.stringify(o)});true;`);

  const onMessage = useCallback(async (e: WebViewMessageEvent) => {
    let m: Msg;
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    try {
      if (m.t === 'save' || m.t === 'share') {
        const safe = m.name.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) || 'HEIMVAR';
        const path = FS.cacheDirectory + safe;
        await FS.writeAsStringAsync(path, m.b64, { encoding: FS.EncodingType.Base64 });
        await Sharing.shareAsync(path, { mimeType: m.mime || 'application/octet-stream', UTI: m.mime === 'application/pdf' ? 'com.adobe.pdf' : undefined, dialogTitle: safe });
        send({ t: 'done', name: safe });
      } else if (m.t === 'print') {
        await Print.printAsync({ html: m.html });
      } else if (m.t === 'open') {
        if (/^(mailto|tel|sms):/i.test(m.url)) Linking.openURL(m.url);
        else await WebBrowser.openBrowserAsync(m.url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
      } else if (m.t === 'lock') {
        if (m.on) {
          const ok = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
          if (!ok) { send({ t: 'lock', on: false, error: 'Face ID ist auf diesem Gerät nicht eingerichtet.' }); return; }
          const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Face ID für HEIMVAR einschalten' });
          if (!r.success) { send({ t: 'lock', on: false }); return; }
        }
        await SecureStore.setItemAsync(LOCK_KEY, m.on ? '1' : '0');
        setLockOn(m.on);
        send({ t: 'lock', on: m.on });
      } else if (m.t === 'apple') {
        if (!(await AppleAuthentication.isAvailableAsync())) { send({ t: 'apple', error: 'Mit Apple anmelden ist auf diesem Gerät nicht verfügbar.' }); return; }
        const raw = Crypto.randomUUID() + Crypto.randomUUID();
        const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
        try {
          const c = await AppleAuthentication.signInAsync({
            requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
            nonce: hashed,
          });
          if (!c.identityToken) { send({ t: 'apple', error: 'Apple hat keine Anmeldung zurückgegeben.' }); return; }
          send({ t: 'apple', token: c.identityToken, nonce: raw, given: c.fullName?.givenName ?? '', family: c.fullName?.familyName ?? '', email: c.email ?? '' });
        } catch (err: any) {
          if (err?.code === 'ERR_REQUEST_CANCELED') send({ t: 'apple', cancel: true });
          else send({ t: 'apple', error: String(err?.message ?? err) });
        }
      } else if (m.t === 'push') {
        if (!Device.isDevice) { send({ t: 'push', error: 'Nur auf einem echten Gerät.' }); return; }
        let st = (await Notifications.getPermissionsAsync()).status;
        if (st !== 'granted') st = (await Notifications.requestPermissionsAsync()).status;
        if (st !== 'granted') { send({ t: 'push', error: 'denied' }); return; }
        const projectId = (Constants.expoConfig as any)?.extra?.eas?.projectId ?? (Constants as any).easConfig?.projectId;
        const tok = await Notifications.getExpoPushTokenAsync({ projectId });
        send({ t: 'push', token: tok.data, platform: Platform.OS });
      } else if (m.t === 'termine') {
        if ((await Notifications.getPermissionsAsync()).status !== 'granted') { send({ t: 'termine', n: 0, off: true }); return; }
        const all = await Notifications.getAllScheduledNotificationsAsync();
        for (const n of all) if ((n.content.data as any)?.kind === 'termin') await Notifications.cancelScheduledNotificationAsync(n.identifier);
        const now = Date.now();
        let k = 0;
        for (const it of (m.items || []).slice(0, 50)) {
          const d = new Date(it.at);
          if (!(d.getTime() > now + 60000)) continue;
          await Notifications.scheduleNotificationAsync({ content: { title: it.titel, body: it.text, data: { kind: 'termin', go: it.go || '' } }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: d } });
          k++;
        }
        send({ t: 'termine', n: k });
      } else if (m.t === 'haptic') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else if (m.t === 'ready') {
        setWebReady(true);
        send({ t: 'lock', on: lockOn });
      }
    } catch (err) {
      send({ t: 'error', message: String((err as Error)?.message ?? err) });
    }
  }, [lockOn]);

  const shouldLoad = useCallback((req: { url: string; navigationType?: string; isTopFrame?: boolean }) => {
    const u = req.url;
    if (u.startsWith('about:') || u.startsWith('data:') || u.startsWith('blob:')) return true;
    if (/^(mailto|tel|sms):/i.test(u)) { Linking.openURL(u); return false; }
    try {
      const h = new URL(u).hostname;
      if (HOSTS.includes(h)) return true;
    } catch { return false; }
    if (req.isTopFrame === false) return true;
    WebBrowser.openBrowserAsync(u, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
    return false;
  }, []);

  // Android: Zurück-Taste schließt erst offene Fenster bzw. geht eine Seite zurück, statt die App zu beenden
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { web.current?.goBack(); return true; });
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaProvider><SafeAreaView style={s.root} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />
      {!offline && (
        <WebView
          ref={web}
          source={{ uri: STARTS[startIdx] }}
          style={s.web}
          originWhitelist={['https://*', 'about:*', 'data:*', 'blob:*', 'mailto:*', 'tel:*']}
          injectedJavaScriptBeforeContentLoaded={BRIDGE}
          onMessage={onMessage}
          onShouldStartLoadWithRequest={shouldLoad}
          onOpenWindow={(e: any) => shouldLoad({ url: e.nativeEvent.targetUrl })}
          javaScriptCanOpenWindowsAutomatically
          setSupportMultipleWindows={false}
          sharedCookiesEnabled
          domStorageEnabled
          allowsBackForwardNavigationGestures
          allowsInlineMediaPlayback
          mediaCapturePermissionGrantType="grant"
          pullToRefreshEnabled
          decelerationRate="normal"
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          keyboardDisplayRequiresUserAction={false}
          applicationNameForUserAgent="HEIMVAR-iOS/1.0.0"
          onLoadEnd={() => { setLoading(false); SplashScreen.hideAsync().catch(() => {}); }}
          onError={() => { if (startIdx < STARTS.length - 1) setStartIdx(startIdx + 1); else setOffline(true); }}
          onContentProcessDidTerminate={() => web.current?.reload()}
        />
      )}
      {loading && !offline && <View style={s.cover}><ActivityIndicator size="large" color={GRUEN} /></View>}
      {offline && (
        <View style={s.cover}>
          <Text style={s.h}>Keine Verbindung</Text>
          <Text style={s.p}>HEIMVAR braucht Internet, damit eure Belege sicher und aktuell bleiben.</Text>
          <Pressable style={s.btn} onPress={async () => { const n = await Network.getNetworkStateAsync(); if (n.isConnected) { SplashScreen.hideAsync().catch(() => {}); setLoading(true); setOffline(false); } }}>
            <Text style={s.btnT}>Erneut versuchen</Text>
          </Pressable>
        </View>
      )}
      {locked && (
        <View style={[s.cover, { backgroundColor: BG }]}>
          <Text style={s.logo}>HEIMVAR</Text>
          <Pressable style={s.btn} onPress={unlock}><Text style={s.btnT}>Mit Face ID entsperren</Text></Pressable>
        </View>
      )}
    </SafeAreaView></SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  web: { flex: 1, backgroundColor: BG },
  cover: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: BG },
  h: { fontSize: 22, fontWeight: '700', color: '#1a1a1a', marginBottom: 8 },
  p: { fontSize: 16, color: '#555', textAlign: 'center', marginBottom: 20 },
  logo: { fontSize: 30, fontWeight: '800', letterSpacing: 4, color: GRUEN, marginBottom: 28 },
  btn: { backgroundColor: GRUEN, paddingHorizontal: 22, paddingVertical: 14, borderRadius: 12 },
  btnT: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
