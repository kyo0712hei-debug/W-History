# 候補札のヒント

- 対象は歴史総合の3区分（B・C・D）。出来事名の下にだけ短い補足を表示する。お題札、採点に使う年代、通常モードの出題範囲は変更しない。
- 初回は86枚（近代化42、国際秩序・大衆化26、グローバル化18）。通常プレイでは登録済みの札だけ表示する。単体HTMLの「ヒント付きの札だけで試遊」では、選んだ範囲の登録済み札だけで出題する。
- `data/event-hints.json` に既存のカードIDをキーとして登録する。1行1事実を基本とし、年号や正解の左右位置を書かない。直接の影響が確認できない場合は共通背景として書き、因果だと断定しない。生成後は `python3 scripts/build_preview.py` を実行する。

## 今回の例と資料

- 北京条約の対英条約第5条は、イギリス人と契約する中国人が開港場から英国船に乗って出国することを認めた。アメリカへの移住を米清間で認めたのは、別のバーリンゲーム・スワード条約。鉄道会社による中国人労働者の雇用は、その対米条約より先に始まっていた。
  - [対英北京条約第5条（条文）](https://worldjpn.net/documents/texts/pw/18601024.T1E.html)
  - [バーリンゲーム・スワード条約（米国務省）](https://history.state.gov/milestones/1866-1898/burlingame-seward-treaty)
  - [中国人鉄道労働者の研究（Stanford）](https://chineserailroadworkers.stanford.edu/virtual/index.html)
- クリミア戦争によってイギリス艦隊がロシア艦を捜して長崎に来たことは、ペリー遠征の公式記録でも確認できる。これをペリーの初来航自体の原因とは書かない。
  - [ペリー遠征の公式記録](https://www.ibiblio.org/pha/USN/Navy/Narrative%20of%20the%20expedition%20of%20an%20American%20squadron%20to%20the%20China%20Seas%20and%20Japan%2C%20performed%20in%20the%20years%201852%2C%201853%2C%20and%201854.pdf#page=87)
