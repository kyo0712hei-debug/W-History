# 年表データ収録状況

更新日: 2026-12-03

## 現在のカード数

| 出題範囲 | 枚数 | データファイル |
| --- | ---: | --- |
| 近代化と私たち | 39 | `data/events.json` |
| 国際秩序の変化や大衆化と私たち | 24 | `data/events.json` |
| グローバル化と私たち | 49 | `data/events.json` |
| 先史・人類の歩み | 15 | `data/pre-modern-events.json` |
| 西アジア・エジプト | 22 | `data/pre-modern-events.json` |
| 南アジア | 15 | `data/pre-modern-events.json` |
| 東アジア | 33 | `data/pre-modern-events.json` |
| 中央アジア・内陸アジア | 14 | `data/pre-modern-events.json` |
| 東南アジア | 15 | `data/pre-modern-events.json` |
| イスラーム世界 | 15 | `data/pre-modern-events.json` |
| ヨーロッパ | 30 | `data/pre-modern-events.json` |
| アメリカ大陸 | 14 | `data/pre-modern-events.json` |
| アフリカ | 14 | `data/pre-modern-events.json` |
| **合計** | **299** | |

## 今回の追加

- 近代以前の分野別カードを187件追加。紀元前700万年頃から1688年頃まで。
- 2023〜2026年の近現代カードを11件追加。最終項目の年代はY-history年表と照合し、2026年の重大事象は別資料も確認した。
- 年代の確度が概数・伝承の場合は `dateQualifier` を付け、回答後の年代表示にも「頃」「伝承」を出す。
- 近代以前は中央アジア・内陸アジア、東南アジアの選択範囲も追加した。

## 残作業

現時点の299件は**初回収録分であり、Y-history年表の全項目ではない**。全件収録の完了を示すカバレッジ表もまだ埋まっていない。次の作業では [カバレッジ表テンプレート](../data/event-coverage-template.csv) に出典ページの年代付き各項目を記録し、各行を「登録済み」「重複統合」「対象外（理由記録）」に確定する。その後、未登録項目と不足する現代・各地域の出来事を追加する。

カード件数を増やす際も、同じ年の札は許容する。月日が確認できるものは `date` に記録し、確認できない年月日を推測で補わない。各スコープで5問を出題できる候補数を維持する。
