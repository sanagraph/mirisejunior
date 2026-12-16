# みらいずジュニア Android アプリ（Capacitor）

`editions/free/src`（公開サイトと同じファイル）を、そのまま APK に入れたアプリです。
ネットなしで動き、Chrome も要りません。

- アプリ名：みらいずジュニア
- パッケージ名：`com.sanagraph.mirisejunior`
- Capacitor 9（`@capacitor/app`、`@capacitor/share`、`@capacitor/filesystem`）

## ブラウザ版との違い

ページの中身は同じです。`webshim.js` が `window.Capacitor` を見て、次の4つだけアプリ用に切り替えます（`MiriseWebShim.inApp`）。

| | ブラウザ（PWA） | アプリ |
|---|---|---|
| 戻るボタン・戻るジェスチャ | 履歴の見張り・CloseWatcher | `App` プラグインの `backButton` で受け止めて、何もしない |
| 「おくる」 | Web Share | `Filesystem` でキャッシュに書き、`Share` で共有シート |
| 「ファイルに ほぞん」 | ダウンロード | `Documents/MiriseJunior/` に書く |
| オフライン | service worker（`sw.js`） | 使わない（ファイルが APK の中にある） |

ほかに、アプリの側で次のことをしています。
- 横向きに固定（`sensorLandscape`）
- 全画面。端からスワイプすると、ステータスバーと戻るボタンが少しだけ出る
- 使っている間は画面を消さない
- 録音のためのマイクの権限（`RECORD_AUDIO`）。初めて録音するときに、許可を聞かれる
- 「ファイルから よみこむ」では、すべてのファイルを選べる。Android は `.sjr` の種類を知らないため

**作品の保存場所はブラウザとは別です。** ブラウザ版で作った作品は、「おくる」で .sjr にして、アプリの「ファイルから よみこむ」で入れてください。

## 作り方（Mac）

必要なもの：Node.js、JDK 21、Android SDK（`ANDROID_HOME`）。

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
```

1. リポジトリの一番上で、アプリ本体をビルドする

   ```bash
   NODE_OPTIONS=--openssl-legacy-provider npm run build
   ```

2. このフォルダで APK を作る

   ```bash
   npm install
   echo "sdk.dir=$ANDROID_HOME" > android/local.properties
   npm run apk:debug      # 試し用（デバッグ署名）
   npm run apk:release    # 配る用（下の「署名」が必要）
   ```

   - できる場所：`android/app/build/outputs/apk/debug/app-debug.apk`（配る用は `release/app-release.apk`）
   - `npm run www`：`editions/free/src` を `www/` にコピーするだけ
   - `npm run sync`：コピーして `android/` に反映するだけ

**アプリを直すとき**は、ふだんどおり `editions/free/src` と `src/` を直します。そのあと 1 と 2 をやり直してください。`www/` と `android/app/src/main/assets/public/` は毎回作り直されるので、直接さわらないでください。

### バージョン

配り直すたびに、`android/app/build.gradle` の `versionCode` を1つ上げてください。上げないと、上書きインストールできません。`versionName` は表示用です。

## 署名（配る用）

配る APK には、自分の鍵で署名します。**この鍵をなくすと、入れたアプリを更新できなくなります。** 鍵とパスワードは、リポジトリに入れないでください（`.gitignore` 済み）。

1. 鍵を作る（パスワードは自分で決めて入力する）

   ```bash
   keytool -genkeypair -v -keystore mirisejunior-release.jks -alias mirisejunior -keyalg RSA -keysize 4096 -validity 36500
   ```

2. このフォルダに `keystore.properties` を作る

   ```
   storeFile=/絶対パス/mirisejunior-release.jks
   storePassword=（鍵のパスワード）
   keyAlias=mirisejunior
   keyPassword=（鍵のパスワード）
   ```

3. `npm run apk:release`

`keystore.properties` がないときの `apk:release` は、署名のない APK になります。そのままではインストールできません。

## タブレットへの入れ方

1. APK をタブレットに送る（Google ドライブ、USB など）
2. タブレットで APK を開く。「提供元不明のアプリ」の許可を聞かれたら、そのアプリ（ドライブ・ファイルなど）に許可する
3. インストール

USB でつないでいるなら、Mac から入れることもできます：`$ANDROID_HOME/platform-tools/adb install -r app-debug.apk`

試し用（デバッグ署名）と配る用（自分の鍵）では署名が違うため、上書きできません。入れ替えるときは、先にアンインストールしてください。**アンインストールすると、アプリの中の作品も消えます。**
