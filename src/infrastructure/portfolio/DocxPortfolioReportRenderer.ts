import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from "docx";
import type { PortfolioDocxReportRenderer } from "../../application/ports/PortfolioDocxReportRenderer.js";
import type { PortfolioReportDocumentContent } from "../../application/portfolio/PortfolioReportContent.js";

function createTable(rows: readonly (readonly string[])[]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map((row, index) => new TableRow({
      children: row.map((text) => new TableCell({
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text,
                bold: index === 0
              })
            ]
          })
        ]
      }))
    }))
  });
}

function heading(text: string): Paragraph {
  return new Paragraph({ text, heading: HeadingLevel.HEADING_1 });
}

export class DocxPortfolioReportRenderer implements PortfolioDocxReportRenderer {
  async render(content: PortfolioReportDocumentContent): Promise<Uint8Array> {
    const children = [
      new Paragraph({ text: content.title, heading: HeadingLevel.TITLE }),
      new Paragraph({ text: `Период: ${content.period}` }),
      new Paragraph({
        children: [new TextRun({ text: content.disclaimer, italics: true })]
      }),
      heading("Показатели"),
      createTable([
        ["Показатель", "Значение"],
        ...content.metrics.map(({ label, value }) => [label, value])
      ]),
      heading("Веса сценария на момент расчёта"),
      createTable([
        ["Актив", "Вес"],
        ...(content.positions.length
          ? content.positions.map(({ ticker, weight }) => [ticker, weight])
          : [["Нет данных", "—"]])
      ]),
      heading("Источники котировок"),
      ...(content.quoteSources.length
        ? content.quoteSources.map((source) => new Paragraph({
            text: source,
            bullet: { level: 0 }
          }))
        : [new Paragraph({ text: "Источники не указаны." })]),
      ...(content.benchmarkDescription
        ? [
            heading("Происхождение benchmark-ставки"),
            new Paragraph({ text: content.benchmarkDescription }),
            createTable([
              ["Дата фиксации", "Ставка, % годовых", "Источник", "Загружено"],
              ...content.benchmarkFixings.map((fixing) => [
                fixing.effectiveDate,
                fixing.annualRatePercent,
                fixing.sourceUrl,
                fixing.fetchedAt
              ])
            ])
          ]
        : []),
      heading("Детерминированная интерпретация"),
      new Paragraph({ text: content.summary }),
      ...content.risks.map((risk) => new Paragraph({
        text: risk,
        bullet: { level: 0 }
      })),
      new Paragraph({ text: "Инвестиционные рекомендации автоматически не формируются." }),
      new Paragraph({
        children: [
          new TextRun({
            text: `ID анализа: ${content.analysisId}. Создано: ${content.createdAt}.`,
            italics: true
          })
        ]
      })
    ];
    const document = new Document({ sections: [{ children }] });
    return Packer.toBuffer(document);
  }
}
