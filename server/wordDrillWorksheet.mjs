import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType
} from "docx";

const ink = "30485B";
const softInk = "667B78";
const rule = "CBD5CF";
const headingFill = "E5EDE3";
const paper = "FFFDF7";
const wordsPerPage = 30;

const borders = {
  top: { style: BorderStyle.SINGLE, size: 5, color: rule },
  bottom: { style: BorderStyle.SINGLE, size: 5, color: rule },
  left: { style: BorderStyle.SINGLE, size: 5, color: rule },
  right: { style: BorderStyle.SINGLE, size: 5, color: rule },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: rule },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: rule }
};

function cell(text, { heading = false, width = 50 } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.PERCENTAGE },
    verticalAlign: VerticalAlign.CENTER,
    shading: {
      type: ShadingType.CLEAR,
      color: "auto",
      fill: heading ? headingFill : paper
    },
    margins: { top: 25, right: 120, bottom: 25, left: 120 },
    children: [
      new Paragraph({
        alignment: heading ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 0, after: 0, line: 190 },
        children: [
          new TextRun({
            text,
            bold: heading,
            color: heading ? softInk : ink,
            font: "Microsoft YaHei",
            size: heading ? 17 : 16
          })
        ]
      })
    ]
  });
}

export function splitWorksheetPages(words) {
  const pages = [];
  for (let index = 0; index < words.length; index += wordsPerPage) {
    pages.push(words.slice(index, index + wordsPerPage));
  }
  return pages;
}

function worksheetTable(words, offset, includeHeader) {
  const rows = [
    ...(includeHeader
      ? [
          new TableRow({
            height: { value: 380, rule: HeightRule.EXACT },
            children: [
              cell("MEANING", { heading: true, width: 68 }),
              cell("SPELLING", { heading: true, width: 32 })
            ]
          })
        ]
      : []),
    ...words.map(
      (word, index) =>
        new TableRow({
          cantSplit: true,
          height: { value: 430, rule: HeightRule.EXACT },
          children: [
            cell(
              `${String(offset + index + 1).padStart(2, "0")}   ${word.meaning}`,
              { width: 68 }
            ),
            cell("", { width: 32 })
          ]
        })
    )
  ];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders,
    rows
  });
}

export async function buildWordDrillWorksheet({ folderTitle, words }) {
  const pages = splitWorksheetPages(words);

  const document = new Document({
    creator: "EchoFolio",
    title: `${folderTitle} Word Drill`,
    description: "Printable spelling worksheet",
    styles: {
      default: {
        document: {
          run: { font: "Microsoft YaHei", size: 20, color: ink },
          paragraph: { spacing: { after: 0, line: 190 } }
        }
      }
    },
    sections: pages.map((pageWords, pageIndex) => {
      const firstPage = pageIndex === 0;
      return {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 600, right: 600, bottom: 600, left: 600 }
          }
        },
        children: [
          ...(firstPage
            ? [
                new Paragraph({
                  spacing: { after: 30 },
                  children: [
                    new TextRun({
                      text: folderTitle,
                      bold: true,
                      color: ink,
                      font: "Georgia",
                      size: 28
                    })
                  ]
                }),
                new Paragraph({
                  spacing: { after: 100 },
                  children: [
                    new TextRun({
                      text: `Word Drill  ·  ${words.length} words`,
                      color: softInk,
                      font: "Arial",
                      size: 16
                    })
                  ]
                })
              ]
            : []),
          worksheetTable(pageWords, pageIndex * wordsPerPage, firstPage)
        ]
      };
    })
  });

  return Packer.toBuffer(document);
}
