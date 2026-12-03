# はさめ！世界史年代Guessr

歴史的出来事を前後の札ではさみ、順番と年代感覚を学ぶブラウザーゲームの試作です。

## 現在できること

- ひとり用：お題の出来事に対し、前後それぞれ5枚、計10枚の候補から前後の札を選ぶ5問ゲーム。
- カジュアル：Supabaseのルームを作成・参加し、最大8人で合計点を競う機能。
- ランク：Supabaseのランダム1対1マッチ、5問またはHP切れまでの対戦。
- 同年の札：日付データを持つ場合、前後判定に年月日を使い、回答後の表示は同年なら月、同じ年月なら日まで細かくする。
- 出題範囲：歴史総合の3区分と、近代以前の分野別区分を選ぶUI。

現行データは **2,989枚**です。Y-history「年表用語索引」の年代付き歴史項目2,985件と、歴史総合に必要な補足4件を収録しました。年表3,123行のうち、出来事ではない時代見出しなど138行は除外理由を記録しています。詳しい分類・件数は[収録状況](docs/content-progress.md)、全項目の対応は[カバレッジ表](data/yhistory-coverage.csv)を参照してください。

## 起動

イベントデータを `fetch()` で読むため、`index.html` をファイルとして直接開かず、プロジェクトのルートでローカルサーバーを起動します。

```sh
python3 -m http.server 8000
```

ブラウザーで `http://localhost:8000` を開きます。オンライン機能にはインターネット接続と `supabase-config.js` が必要です。ひとり用はSupabase設定が無くても遊べます。

見た目とひとり用の流れだけをすぐ確認する場合は、全CSS・ゲーム処理・2,989枚のデータを内包した [`preview-standalone.html`](preview-standalone.html) を直接開いてください。ファイルを直接開いて動作し、通信対戦は利用できません。更新後は `python3 scripts/build_preview.py` で再生成します。

## Vercel

リポジトリをVercelに読み込み、Framework Presetを **Other** にします。ビルドコマンドは空欄、出力ディレクトリはプロジェクトルートの静的ファイルを配信する設定にします。Supabaseのブラウザー向けURLとPublishable keyは `supabase-config.js` に設定します。Service role keyは絶対にブラウザーへ置きません。

## Supabase

オンライン用DB定義は `supabase/migrations/20261203000000_hasame_multiplayer.sql` です。現在の一時接続先に適用済みです。匿名ログインを使うため、Supabase AuthでAnonymous Sign-Insを有効にしてください。別アカウントで作り直す手順、既知の制約、データ範囲は[引き継ぎ実装書](docs/implementation-handoff.md)にまとめています。

## 資料

- [引き継ぎ実装書](docs/implementation-handoff.md)
- [単独HTMLプレビュー](preview-standalone.html)
- [カリキュラム範囲と内容方針](docs/curriculum-scope.md)
- [年表データ収録状況](docs/content-progress.md)
- [イベントデータ](data/events.json)
- [近代以前のイベントデータ](data/pre-modern-events.json)
- [歴史総合の補足カード](data/curriculum-supplements.json)
- [年表全件のカバレッジ表](data/yhistory-coverage.csv)
- [年表データ生成スクリプト](scripts/build_yhistory_dataset.py)
- [単体HTML生成スクリプト](scripts/build_preview.py)
- [年表全件のカバレッジ表テンプレート](data/event-coverage-template.csv)
- [Supabase migration](supabase/migrations/20261203000000_hasame_multiplayer.sql)
