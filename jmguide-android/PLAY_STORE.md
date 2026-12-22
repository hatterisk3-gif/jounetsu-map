# JMGuide Play ストア提出メモ

今回の配布は総合案内所の APK です。Play 申請時は次を使います。

## ビルド

- サイドロード APK: `assembleSideloadRelease`（`REQUEST_INSTALL_PACKAGES` あり）
- Play 提出 AAB: `bundlePlayRelease`（`REQUEST_INSTALL_PACKAGES` なし）
- 手順: `jmguide-android/build-release.ps1`

## データセーフティ記入の目安

- アカウント情報: スタッフID、氏名、所属組織。本人確認と権限制御のため。
- 業務データ: 圃場、作業記録、在庫、農機、予定。農園内の業務管理のため。
- 位置情報: 利用中のみ。地図表示と天気の地点決定。バックグラウンドでは取得しない。
- 写真: ユーザーが選んだ写真のみ。広いライブラリ権限は使わない。
- 通知: 作業連絡と更新案内。
- 第三者販売なし。Supabase / Cloudflare R2 に保管。

## 申請前チェック

- プライバシーポリシー: https://jounetsu-map.pages.dev/privacy.html
- アプリ内アカウント削除: マイページ
- targetSdk は既存 Capacitor 設定に合わせる
- ストア掲載用スクリーンショットと説明文は申請時に用意する
