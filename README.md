# LoveLive! Dance Formation Analysis & Practice System

ラブライブ！シリーズ（μ's / Aqours / 虹ヶ咲 / Liella! / 蓮ノ空 / イキヅライブ！）向けの定点カメラ・フォーメーション解析＆ダンス練習ツールです。

## クイックスタート（Windows）

> **ローカル起動で「映像を追加 → 自動同期」がそのまま利用できます**（`http://127.0.0.1:18763` 上でフロントエンドと音声同期 API を同一オリジンで起動するため、別サービスの起動やブラウザのローカル接続許可は不要です）。

1. [Releases](https://github.com/senba1000m3/lovelivecopy-formation/releases) から **[`StartFormation.cmd`](./StartFormation.cmd)** をダウンロードしてダブルクリックします（リポジトリを ZIP ダウンロード／`git clone` した場合はフォルダ直下の `StartFormation.cmd` をそのまま実行できます）。
2. 初回起動時は必要なファイルと環境が自動でセットアップされます：
   - `.cmd` 単体で実行した場合、自動で最新データを `%LOCALAPPDATA%\LoveLiveFormation` にダウンロード＆展開します。
   - `Node.js` や `uv` が未インストールの場合、Windows の `winget` で自動インストールします。
   - フロントエンドの依存パッケージと、軽量な Python 音声同期環境（`numpy` / `scipy` / `yt-dlp` / `ffmpeg`）を自動構築します。
   - 準備完了後、自動でブラウザが開き `http://127.0.0.1:18763` にアクセスします。
3. 画面上の **「映像を追加」** から YouTube の URL を入力すると、ローカルで音声を解析して自動同期・連動再生できます。

> 初回インストール後に再起動を促すメッセージが表示された場合は、ウィンドウを閉じてからもう一度 `StartFormation.cmd` をダブルクリックしてください。

## 構成（Architecture）

- `shared/` — `formation.json` の TypeScript / Pydantic スキーマおよびラブライブ！各グループのメンバーカタログ（`shared/roster/catalog.json`）。
- `pipeline/` — Python `uv` による映像・音声解析パイプライン（yt-dlp / ffmpeg / YOLO11-pose + BoT-SORT-ReID / ホモグラフィ変換 / Savitzky-Golay 平滑化 / librosa ビート解析 / ローカル音声同期サーバー `sync_server.py`）。
- `web/` — Vite + React + TypeScript + Tailwind によるインタラクティブ UI（2D フォーメーション・3D ステージ・1/2/4 分割同期再生・骨格／輪郭／背面陰影オーバーレイ・別窓同期・全画面・8カウントタイムライン・練習モード）。
