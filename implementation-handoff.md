# 「はさめ！世界史年代Guessr」引き継ぎ実装書

更新日: 2026-12-03  
目的: この試作を別のSupabaseアカウント・Vercelプロジェクトで、ゼロから再構築するための仕様と作業順を残す。

---

## 0. 先に読む：現在地と未完了事項

このプロジェクトには、ブラウザーで動くゲーム、Supabaseオンライン対戦の試作、Vercel向け静的配信設定、DB migrationがある。2026-12-03時点でゲームデータは**計2,989枚**。Y-history「年表用語索引」の年代付き歴史項目2,985件と、歴史総合を補う4件を収録した。カバレッジ表には年表全3,123行を記録し、出来事ではない見出しなど138行は除外理由を残している。

現在の一時接続先はSupabaseプロジェクト `organic-room-auth`（project ref: `mpzvoafdworgxklvszhw`）である。再構築時はこの接続先を使い回さず、新しいアカウントの新プロジェクトへmigrationを適用し、公開キーを差し替える。

Y-history年表の年代付き歴史項目は収録済み。近代以前の分野別分類、18世紀以後の時期別分類、補足カードも実装済み。別アカウントで再構築するときは、データ生成スクリプト、JSON、カバレッジ表、補足カードを同じ版として移す。

| 状態 | 内容 |
| --- | --- |
| 実装済み | ひとり用の5問ゲーム、10枚の候補から左右を選ぶ操作、順序判定、幅に応じた採点、回答後の年表表示 |
| 実装済み | 年・月・日を持つ出来事の比較と、同年・同月のときだけ表示精度を上げるルール |
| 試作実装済み | Supabase匿名ログイン、最大8人のカジュアルルーム、ランダム1対1ランク戦、Realtime更新 |
| 準備済み | 静的ファイルをVercelへ接続する設定、Supabase用の公開クライアント設定 |
| 実装済み | 年表の歴史項目2,985件、年表外補足4件、分類選択、カバレッジ表 |
| 実装済み | 2,989件を埋め込んだ単体HTMLプレビューと、再生成スクリプト |
| 未完了 | オンライン機能の手動操作確認、ランク不正対策、公開後の監視・データ保持方針 |

## 1. 再構築の推奨順

1. **コードとデータを移す**: このフォルダー全体を新しいGitリポジトリへコピーする。年表データ、ゲーム画面、migration、設定ファイルを同じリリースで管理する。
2. **完成した年表データを移す**: `data/` の3 JSONとカバレッジ表を移す。カードデータを変更する場合は、根拠を確認し、カバレッジ表・収録状況・単体HTMLを同時に更新する。
3. **新しいSupabaseを用意する**: 新しいアカウントでプロジェクトを作り、Anonymous Sign-Insを有効化する。
4. **DBを作る**: `supabase/migrations/20261203000000_hasame_multiplayer.sql` を新プロジェクトのSQL Editorで実行する。Supabase CLIを使う場合は `supabase init` 後にこのmigrationを `supabase/migrations/` へ置き、`supabase link --project-ref <新project-ref>` → `supabase db push` を実行する。
5. **ブラウザー設定を入れ替える**: `supabase-config.js` のURLとPublishable keyを新プロジェクトの値へ変更する。Secret keyやservice_role keyは絶対に入れない。
6. **Auth URLを設定する**: Supabase AuthenticationのSite URLにVercel本番URLを設定し、localhost、Vercel preview、本番ドメインをRedirect URLsに追加する。
7. **Vercelへ接続する**: GitリポジトリをImportし、Framework PresetはOther、Build Commandは空欄、静的ファイルのRoot Directoryはプロジェクトのルートにする。`index.html`、`game.js`、`styles.css`、`data/`、`supabase-config.js` が同じ配置で配信されることを確認する。
8. **手動確認を行う**: ひとり用の各出題範囲、同年カードの表示、ルーム作成・参加・開始、8人上限、ランクのマッチ・回答待ち・HP・終了を確認する。

### 新しいプロジェクトで使うもの

- `index.html`, `styles.css`, `game.js`
- `data/events.json` と追加デッキのJSON
- `supabase/migrations/20261203000000_hasame_multiplayer.sql`
- `supabase-config.js`（URL・Publishable keyを新プロジェクト用へ差し替え）
- `vercel.json`

現アカウントのSupabaseプロジェクトは仮置きである。別アカウントへ移す場合、オンラインルーム、匿名ユーザー、レートはそのまま移行できると見込まない。ゲームコードと年表データを移し、新DBは空の状態から作る。レートを引き継ぐ必要がある場合は、匿名利用のままにせず、引き継ぎ可能なログイン方式と本人対応を先に設計する。

## 2. ゲーム仕様

### 2.1 ひとり用・カジュアル共通

- 1ゲームは5問。1問ごとに年代を隠したお題カードを1枚表示する。
- お題より前の近い出来事5枚、お題より後の近い出来事5枚、合計10枚を候補として出す。
- プレイヤーは候補から1枚を左（前）、1枚を右（後）へ置く。
- 左の日時 < お題の日時 < 右の日時なら順序正解。それ以外は0点。
- 正解時は左右カードの日時差が狭いほど高得点。現在は候補内で最狭の正しい幅を1000点、最広の幅を0点として線形換算する。
- カジュアルは全員が同じルームIDをseedとして問題順と候補順を作り、各自の合計点をSupabaseへ提出する。ルームは2〜8人、全員準備完了後にホストが開始する。

### 2.2 日付の扱い

- データは分かる限り年月日まで保存する。年だけのときは `date: "1789"`、月まで分かるときは `date: "1789-07"`、日まで分かるときは `date: "1789-07-14"` の形式にする。
- 継続期間や世紀幅は `precision: "range"` とし、`rangeStartYear`, `rangeEndYear`, `dateLabel` を保存する。確定点として扱えない期間内の出来事同士は前後判定から外す。
- `precision` は `year` / `month` / `day` / `range`。期間・世紀幅は `rangeStartYear` / `rangeEndYear` と表示用の `dateLabel` を持つ。年月日が不明なものに推測の日付を足さない。
- 問題中のカード名に書かれた年号・世紀・日付注記は表示時に取り除く。日付データは前後判定と回答後の年表表示に保持する。「第2回」「ルイ16世」「10年任期」など、名称や期間の数字は残す。日付だけの見出しは出題候補から除外する。
- 同年の前後関係は、両方のカードに月がある場合のみ比較する。同じ年月なら、両方に日がある場合のみ比較する。厳密な順番を決められない同日・同精度のカード同士は、前後判定の候補にしない。
- 回答後の表示は、比較対象に同じ年の出来事が含まれる場合は月まで表示する。同じ年月の別出来事も含まれる場合は、日まで分かるカードに日を表示する。
- 紀元前の年は負数（例: 紀元前500年は `date: "-500"`）で保持する。年0は使用しない。紀元前後の表示と年幅は別途、文化圏・暦法の扱いを確認する。

### 2.3 出題範囲

ひとり用は歴史総合の3区分（B/C/D）に限定し、近代以前の元データは保存する。全範囲では1問ごとに小区分を抽選し、その範囲の札だけを読み込む。「時代を横断（入門）」では区分をまたいだ出題ができる。親区分は `unit`、個別項目は `scope` で抽出する。

| ID | 表示区分 | データの分類方針 |
| --- | --- | --- |
| 親区分 | `scope` | 画面表示 | 期間の目安 |
| --- | --- | --- | --- |
| B `modernization` | `eighteenth-century` | 18世紀の世界とアジア | 1700〜1759年 |
| B | `industrial-revolution` | 産業革命・アメリカ独立前後 | 1760〜1788年 |
| B | `french-revolution` | フランス革命・ナポレオン前後 | 1789〜1815年 |
| B | `vienna-order` | ウィーン体制・国民国家 | 1816〜1848年 |
| B | `imperialism` | 産業化・帝国主義前後 | 1849〜1913年 |
| C `international-order` | `world-war-one` | 第一次大戦・戦後秩序 | 1914〜1923年 |
| C | `mass-society` | 大衆社会・世界恐慌 | 1924〜1938年 |
| C | `world-war-two` | 第二次大戦・戦後改革 | 1939〜1946年 |
| D `globalization` | `early-cold-war` | 冷戦開始・脱植民地化 | 1947〜1960年 |
| D | `cold-war-growth` | 冷戦・高度経済成長 | 1961〜1979年 |
| D | `cold-war-end` | 新自由主義・冷戦終結 | 1980〜1991年 |
| D | `globalization-era` | 冷戦後のグローバル化 | 1992年〜現在 |

近代以前は `prehistory`, `west-asia`, `south-asia`, `east-asia`, `central-asia`, `southeast-asia`, `islamic-world`, `europe`, `americas`, `africa`, `cross-regional` に分類する。地域を断定できない項目や広域交流は `cross-regional` にまとめる。

### 2.4 ひとり用の難易度・年代幅

- 難易度は入門307枚、普通817枚（入門を含む）、上級1,686枚。選定基準と山川『現代の歴史総合』公開目次の扱いは [難易度設計](docs/difficulty-design.md) を参照。
- 年代幅は候補10枚の最古と最新の差。入門の「おまかせ」は最大150年で、特定の幅を目標にしない。普通・上級の「おまかせ」はお題に近い札を優先する。どの難易度でも上下限を指定して抽選できる。
- お題と前後関係を判定できる札を前後5枚ずつ出す。指定幅で10枚そろわない場合、全範囲では別の出題区分を探し、ほかに候補がなければ指定幅を広げるよう案内する。自動で上限を緩めない。実際の幅は回答後に表示する。
- `node scripts/build_decks.cjs` で `data/deck-manifest.json` と区分別デッキを生成し、次に `python3 scripts/build_preview.py` で単体HTMLを生成する。両方を同一リリースに含める。回帰テストは `node tests/test_deck_selection.cjs` と `node tests/test_round_spread.cjs`。

### 2.5 得点とランク

- 各問の最大は1000点、5問の最大は5000点。
- ランクは初期HPを各プレイヤー5000とする。各ラウンドで、点数差の分だけ低得点側がダメージを受ける。
- 5問終了またはHPが0になった時点で終了。HP同数の場合は累計点で勝敗を決める。勝敗後にElo式（初期実装K=24）でレートを更新する。
- ルーム・ランク両方のスコアと正誤は現在クライアントから送られる。これは試作であり、不正耐性がない。公開ランクを公平に運営するには、正解日時・候補・スコア計算をサーバー側で検証する設計に移す。

## 3. 実装構成

| ファイル | 役割 |
| --- | --- |
| `index.html` | ホーム、範囲選択、対戦ロビー、ゲーム、結果画面 |
| `preview-standalone.html` | 現在のカードデータ・CSS・ゲーム処理を内包する単独HTML確認版。通信機能なし |
| `styles.css` | GeoGuessrを参考にした夜空・紫・金を基調とするレスポンシブUI |
| `game.js` | イベント読込、出題、順序判定、採点、Supabase Auth/Realtime/RPC |
| `supabase-config.js` | Supabase URLと公開Publishable key。ブラウザーへ配布される値のみ |
| `data/events.json` | Y-history年表の近現代イベント1,710件 |
| `data/pre-modern-events.json` | Y-history年表の近代以前イベント1,275件 |
| `data/curriculum-supplements.json` | 年表外の歴史総合補足4件 |
| `data/yhistory-coverage.csv` | 年表全3,123行のカード化・除外記録 |
| `scripts/build_yhistory_dataset.py` | 行番号付き年表テキストから2つのデッキとカバレッジ表を生成 |
| `scripts/build_preview.py` | CSS・ゲーム処理・3データJSONを単体HTMLへ内包 |
| `supabase/migrations/20261203000000_hasame_multiplayer.sql` | オンライン用テーブル、RLS、RPC、Realtime登録 |
| `vercel.json` | 静的ファイル配信時の簡易設定 |

ブラウザーから `data/events.json` を `fetch()` するため、ローカルは `python3 -m http.server 8000` などのHTTPサーバーで開く。`file://` で直接開くとJSON読み込みが失敗する。

### 3.1 イベントJSONの標準形

```json
{
  "id": "event-slug-1789",
  "date": "1789-07-14",
  "precision": "day",
  "title": "バスティーユ牢獄襲撃",
  "region": "ヨーロッパ",
  "unit": "B",
  "scope": "french-revolution",
  "theme": "市民革命",
  "source": "https://example.org/source"
}
```

`id` は全データで重複させない。`date` はゲーム内のソートに使い、範囲データには `rangeStartYear` / `rangeEndYear` を付ける。`unit` は学習指導要領上の区分B/C/Dを保持し、近代以前は省略可。`scope` は表にある個別区分。`region` / `theme` は表示・出題偏り確認用。`source` は年代を確認した資料を置く。必要なら `sourceSecondary`、`sourceNote`、`dateNote`、`dateQualifier`、`reviewedAt`、`dateStatus` を付け、編集者が根拠を確認できるようにする。

同一イベントの複数表記はIDを増やさず統合する。複数の独立事象を一枚の札へ詰め込まない。過程・期間を扱うときは「開始」「成立」「終結」など、前後を判定できる基準点をタイトルで明確にする。

## 4. 歴史データの完成手順

### 4.1 学習範囲の基準

- 文部科学省の高等学校学習指導要領「歴史総合」を学習範囲の基準とする。指導要領は内容の枠組みを示すもので、個別出来事を全件指定する公式年表ではない。
- 日本史探究・世界史探究は将来追加可能な構造にする。ただし現行のユーザー指定では、指定年表の全項目を取り込むことが先。
- 年代の初期照合元は[Y-history「年表用語索引」](https://www.y-history.net/appendix/appendix-yogo-nenpyo.html#18c-ad)。このページにある年表項目を一件ずつデータ化し、歴史総合の3区分、または近代以前の分野別区分へ割り当てる。
- 年表に無いが学習上必要な出来事も追加する。追加カードには別の信頼できる根拠を記録し、なぜ必要か（指導要領との対応）を編集記録に残す。

### 4.2 全件登録・照合の再現手順

1. Y-historyページの本文から年表部分を取得し、各行を `行番号: 本文` 形式のUTF-8テキストへ保存する。再生成時は `python3 scripts/build_yhistory_dataset.py --input <行番号付きテキスト>` を使う。入力元ページは同スクリプトの `SOURCE_URL` に記録されている。
2. 1行に独立した事象が複数ある場合は、順番を学べる単位へ分割する。文化・制度・技術の開始時期も、年代が教材上有用ならカードにできる。
3. 事実と日付の範囲を照合する。特定の日が分からなければ年・月の精度で登録し、ページ内の概数（「頃」「世紀」）を確定日のように扱わない。
4. タイトルはカードに必要な短い表現へ要約する。出典の長い解説文・配列を丸ごと転載しない。必要な補足は独自の短い解説と別出典で記述する。
5. 各カードへ `scope`, `unit`, `region`, `theme`, `source` を設定し、近代以前はユーザーが選べる分野へ割り当てる。大陸間・広域交流のカードは複数地域が読み取れる `region` にする。
6. 同年・同月のカードについて年月日を調べる。年月日が確認できない同時期カードは、無理に前後関係を作らず、正確な順序を判定できない組として扱う。
7. 全出典項目に一意なIDを割り当て、カバレッジ表に「登録済み」「対象外とした理由」を記録する。
8. 年表全3,123行のうち、歴史項目2,985件がカード化され、見出し等138行に除外理由が残っていることを照合する。出典の記述が不確実な項目は `dateStatus: "approximate"` などで明示する。

ひとり用の歴史総合デッキは1,686枚（近代化710枚、国際秩序・大衆化422枚、グローバル化554枚）。元データと分類を更新したら、上記の順に区分別デッキと単体HTMLを再生成する。

### 4.3 完了の受け入れ条件

- 出典の年代付き歴史事象が全てカバレッジ表に存在し、各項目がデータにあるか、除外理由が記録されている。
- Y-history外から追加したカードは、追加理由・出典・学習項目が記録されている。
- 各カードの日付精度と分類が埋まり、ID重複がない。
- 各選択範囲で5問出題できるだけの前後カードがそろう。満たせない小範囲は範囲を細分化しすぎず、明示的に「準備中」にする。
- 古代・紀元前、月日不明、同年、同月の表示がデータ定義に合う。

## 5. Supabase構成

現行の試作用DBでは、既存の有機化学ゲームのテーブルを触らないよう、全ての追加物に `hasame_` 接頭辞を付けている。別アカウントでは新規プロジェクトにmigrationのみ適用する。

### 5.1 テーブル

| テーブル | 役割 |
| --- | --- |
| `hasame_rooms` | ルームコード、ホスト、状態、最大人数（8） |
| `hasame_room_players` | ルーム参加者、表示名、準備状態、得点、終了時刻 |
| `hasame_ranked_profiles` | レート、対戦数、勝敗 |
| `hasame_ranked_matches` | 1対1対戦、HP、累計点、状態、勝者 |
| `hasame_ranked_queue` | ランダムマッチング待機列 |
| `hasame_ranked_round_answers` | ラウンドごとの提出点・選択札・正誤 |

### 5.2 RPC

- `hasame_create_room(p_display_name)`
- `hasame_join_room(p_code, p_display_name)`
- `hasame_set_room_ready(p_room_id, p_ready)`
- `hasame_start_room(p_room_id)`
- `hasame_submit_room_score(p_room_id, p_score)`
- `hasame_leave_room(p_room_id)`
- `hasame_join_ranked_queue(p_display_name)`
- `hasame_leave_ranked_queue()`
- `hasame_submit_ranked_round(p_match_id, p_round_number, p_points, p_left_event_id, p_right_event_id, p_correct)`

RLSではメンバー本人に必要な読み取りだけを許可し、テーブルへの直接書き込みを拒否する。状態更新は `SECURITY DEFINER` RPCで行う。ルーム・対戦の更新はSupabase RealtimeのPostgres Changesで購読する。

### 5.3 Authと公開キー

- フロントエンドは `supabase-config.js` からSupabase URLと `sb_publishable_...` の公開Publishable keyを使う。
- マッチ前に `supabase.auth.signInAnonymously()` を呼ぶため、Supabase AuthのAnonymous Sign-Insを有効にする。
- Publishable keyはブラウザーへ配布される前提の公開キーで、RLSが必須。`service_role` / Secret keyはHTML、JS、Vercelの公開環境変数、Gitへ入れない。
- `index.html` はSupabase JS v2をCDNから読み込む。通信・CDN障害時はオンライン機能が利用できない。

### 5.4 公開前に解決する安全性

1. 現在のランク計算RPCはクライアント送信の点を受け入れる。将来はサーバー側で正誤・点数を再計算する。
2. `events.json` に全日付が載るため、静的ファイルを調べれば正解日が分かる。ランクの秘匿性が必要なら、候補提示と正答判定をEdge Functionまたはサーバー上で行い、回答前に正解日を公開しない。
3. ランク戦の両者に同じ問題・候補を出す前提は、同じデータ版・同じコード版が配信されていることに依存する。データ更新時は対戦中の部屋とリリース版の扱いを決める。
4. 匿名ユーザーはアプリ再インストールやブラウザーデータ消去後に本人を復元できない。レート保存を重視する段階では、アカウント連携を設計する。
5. ルームコードは共有用の秘密ではない。個人情報や不適切な表示名への対応、ルーム放置・離脱後のクリーンアップを追加する。

## 6. Vercel・ドメイン移行

- 本アプリはビルド不要の静的サイト。VercelでFramework PresetをOtherとし、リポジトリのルートから静的ファイルを配信する。
- Git Import後、Preview URLで画面とJSONロードを確認し、その後Productionへ公開する。独自ドメインを使う場合はVercel側のドメイン設定とDNS設定を行い、Supabase Auth URL allow listにも登録する。
- `vercel.json` は基本的なURL設定のみ。環境変数へサーバー秘密鍵を置く必要はない。
- 別Supabaseへ移す際は `supabase-config.js` を新URL/新Publishable keyへ差し替え、SupabaseのAuth URLを新Vercelドメインへ更新する。古いプロジェクトに対するコード・キー・ドメイン参照が残っていないか確認する。
- VercelにProductionデプロイはまだ行っていない。公開先アカウント、ドメイン、Git repository、課金設定は移行先で決める。

## 7. ローカル開発・更新

```sh
python3 -m http.server 8000
```

`http://localhost:8000` で開く。HTMLは `game.js`、`styles.css`、JSONデータを相対パスで参照しているため、サブディレクトリ配下に置く場合はVercelのRoot Directoryか参照パスをそろえる。

イベントデータを追加するときは、重複ID・日付形式・精度・範囲・出典を確認し、カード数と各スコープの出題可能数を更新する。変更した年表データとクライアントコードは、対戦中の参加者に同じデータが配信されるよう同じリリースで公開する。

## 8. 既知の注意点

- カードの年表収録は完了しているが、個々のタイトルや分類の編集改善は継続できる。修正時はカバレッジ表の`event_id`を保ち、単体HTMLも再生成する。
- 近現代の子カテゴリは歴史総合B/C/Dの時代を区切るプレイ用分類。親区分は`unit`で集めるため、範囲境界年も個別カードの分類を保持する。
- ゲーム内の時間幅は年の一部を小数化した近似値で、紀元前、暦の変更、長期間の出来事を厳密な実時間へ変換するものではない。
- オンライン試作の手動動作・負荷・不正耐性は未確認。公開前に運用仕様とサーバー側採点を固める。

## 9. 出典

- 文部科学省「高等学校学習指導要領（平成30年告示）」地理歴史科
- 文部科学省「高等学校学習指導要領解説 地理歴史編」
- [世界史の窓「年表用語索引」](https://www.y-history.net/appendix/appendix-yogo-nenpyo.html#18c-ad)
- 年代の確定は上記だけに依存せず、各項目で確認可能な資料を個別に記録する。
