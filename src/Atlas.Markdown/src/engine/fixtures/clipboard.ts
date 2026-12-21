/**
 * Clipboards as real applications write them, cut down to the markup that matters (class names, conditional comments and `mso-` styles as
 * Word and Excel write them, `role="checkbox"` of Google Docs, the hidden inputs of GitHub). `engine/clipboardCorpus.test.ts` pastes each.
 */
export interface ClipboardSample { readonly html?: string; readonly text: string; readonly png?: boolean }

const office = (body: string) => `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta name=Generator content="Microsoft Word 15"><style><!-- p.MsoNormal {margin:0cm;} --></style></head><body lang=CS><!--StartFragment-->${body}<!--EndFragment--></body></html>`
const wordItem = (list: string, level: number, marker: string, text: string) =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${level * 36}.0pt;mso-add-space:auto;text-indent:-18.0pt;mso-list:${list} level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-fareast-font-family:Symbol'><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>${text}<o:p></o:p></p>\n`

export const clipboardSamples = {
  wordLists: {
    html: office(`<h1><span lang=CS>Postup<o:p></o:p></span></h1>\n${wordItem('l0', 1, '·', 'První <b>tučně</b>')}${wordItem('l0', 2, 'o', 'Vnořená')}${wordItem('l0', 1, '·', 'Druhá')}<p class=MsoNormal>Mezi seznamy<o:p></o:p></p>\n${wordItem('l1', 1, '3.', 'Třetí krok')}${wordItem('l1', 2, 'a)', 'Podkrok')}${wordItem('l1', 1, '4.', 'Čtvrtý krok')}`),
    text: 'Postup\n·\tPrvní tučně\no\tVnořená\n·\tDruhá\nMezi seznamy\n3.\tTřetí krok\na)\tPodkrok\n4.\tČtvrtý krok',
  },
  wordRomanList: {
    html: office(['i.', 'ii.', 'iii.', 'iv.'].map(marker => wordItem('l0', 1, marker, marker)).join('')),
    text: 'i.\ti.\nii.\tii.\niii.\tiii.\niv.\tiv.',
  },
  wordLetterList: {
    html: office(`${wordItem('l0', 1, '1.', 'první')}${[...'abcdefghijk'].map(letter => wordItem('l0', 2, `${letter})`, letter)).join('')}${wordItem('l0', 1, '2.', 'druhý')}${wordItem('l0', 2, 'a)', 'znovu')}`),
    text: '1.\tprvní\na)\ta\n2.\tdruhý\na)\tznovu',
  },
  footnoteLink: { html: '<p>Text<sup><a href="https://e.test/x">1</a></sup> a <sup><a href="https://e.test/2">2</a>,<a href="https://e.test/3">3</a></sup></p>', text: 'Text1 a 2,3' },
  wordFormatting: {
    html: office(`<p class=MsoNormal>Voda je H<sub>2</sub>O, plocha 5 m<sup>2</sup> a <span style='background:yellow;mso-highlight:yellow'>pozor</span>.<o:p></o:p></p>`),
    text: 'Voda je H2O, plocha 5 m2 a pozor.',
  },
  outlookImage: {
    html: office(`<p class=MsoNormal>Dobrý den,<o:p></o:p></p><p class=MsoNormal><img width=200 height=60 src="cid:image001.png@01DB0000.00000000" alt="logo"></p><p class=MsoNormal>S pozdravem<br>Jana Nováková<o:p></o:p></p>`),
    text: 'Dobrý den,\n\nS pozdravem\nJana Nováková',
  },
  excel: {
    html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body link="#0563C1"><table border=0 cellpadding=0 cellspacing=0 width=292 style='border-collapse:collapse;width:219pt'><!--StartFragment-->
 <col width=64 span=2 style='width:48pt'><col width=164 style='mso-width-source:userset;width:123pt'>
 <tr height=20 style='height:15.0pt'><td colspan=2 height=20 class=xl65 width=128 style='height:15.0pt;width:96pt'>Dodavatel</td><td class=xl66 style='text-align:justify'>Poznámka</td></tr>
 <tr height=20 style='height:15.0pt'><td height=20>Alfa</td><td align=right>1 200,50</td><td></td></tr>
<!--EndFragment--></table></body></html>`,
    text: 'Dodavatel\t\tPoznámka\nAlfa\t1 200,50\t\n',
    png: true,
  },
  googleSheets: {
    html: `<meta name="generator" content="Sheets"/><style type="text/css"><!--td {border: 1px solid #cccccc;}--></style><table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1" style="table-layout:fixed;width:0px" data-sheets-root="1"><colgroup><col width="100"/><col width="100"/></colgroup><tbody><tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px;" data-sheets-value="{}">Alfa</td><td style="overflow:hidden;padding:2px 3px;text-align:right;">5</td></tr></tbody></table>`,
    text: 'Alfa\t5',
  },
  googleDocs: {
    html: `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1f"><ul style="margin-top:0;"><li dir="ltr" role="checkbox" aria-checked="true" style="list-style-type:none;"><p dir="ltr" role="presentation"><span style="font-weight:400;">hotovo</span></p></li><li dir="ltr" role="checkbox" aria-checked="false"><p dir="ltr" role="presentation"><span style="font-weight:700;">zbývá</span></p></li></ul><ul><li dir="ltr"><p>bod</p></li><ul><li dir="ltr"><p>vnořený</p></li></ul></ul></b>`,
    text: 'hotovo\nzbývá\nbod\nvnořený',
  },
  gitHubTasks: {
    html: `<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled checked> Hotovo</li><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled> Zbývá<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" disabled> Vnořený</li></ul></li></ul>`,
    text: 'Hotovo\nZbývá\nVnořený',
  },
  webTable: {
    html: `<table class="wikitable"><caption>Ceník</caption><colgroup><col width="auto"><col width="120"></colgroup><thead><tr><th style="text-align: start">Plán</th><th style="text-align: center">Cena</th></tr></thead><tbody><tr><td rowspan="0">Základ</td><td>10</td></tr><tr><td colspan="0">12</td></tr></tbody></table>`,
    text: 'Ceník\nPlán\tCena\nZáklad\t10\n12',
  },
  webCheckboxes: { html: `<p><input type="checkbox" checked> Souhlasím</p>`, text: 'Souhlasím' },
  initials: { text: 'J. Novák' },
  floor: { text: '2. NP, dveře 5' },
  legalForm: { text: 'a. s. Firma' },
  dates: { text: '3. 5. 2026 Porada\n7. 5. 2026 Odevzdání' },
  datesWithoutYear: { text: '3. 5. Porada\n7. 5. Odevzdání' },
  datesInWords: { text: '3. května Porada\n30. listopadu Odevzdání' },
  datesInARow: { text: '3. 5. a\n4. 5. b\n\n5. 5. c' },
  datesInBullets: { text: '- 3. 5. porada\n- 4. 5. oslava\n- 30. listopadu' },
  floorsInAList: { text: '1. přízemí\n2. 3. patro\n3. 5. patro' },
  dateInAList: { text: '1. a\n2. 1. května je svátek\n3. c' },
  looseList: { text: '1. a\n   pokračování\n   - bod\n\n2. 3. patro' },
  nestedFloors: { text: '- dům\n  1. a\n  2. 3. patro' },
  dateAfterAList: { text: '1. a\n\nText\n\n2. 5. porada' },
  fullDateAfterAList: { text: '1. a\n\n2. 5. 2026 porada' },
  dateUnderAHeading: { text: '1. a\n# Květen\n2. 5. porada' },
  dateBelowANestedList: { text: '1. a\n   1. b\n2. c\n\n   2. 5. porada' },
  numbersWithGaps: { text: '1. a\n5. b\n9. c' },
  numbersAllOnes: { text: '1. a\n1. b\n1. c' },
  numbersInARow: { text: '4. a\n5. b\n   1. c\n   3. d\n6. e' },
  fileNames: { text: 'Viz README.md a setup.py na https://example.test/a, www.example.com a jan@example.com' },
  arithmetic: { text: 'a * b * c a 2 _ x _ 3' },
  tabSeparated: { text: 'Jméno\tČástka\nAlfa\t5' },
} satisfies Record<string, ClipboardSample>
