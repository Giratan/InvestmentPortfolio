import { createRequire } from "node:module";
import type { PortfolioPdfReportRenderer } from "../../application/ports/PortfolioPdfReportRenderer.js";
import type { PortfolioReportDocumentContent } from "../../application/portfolio/PortfolioReportContent.js";

interface PdfMakeFontFamily {
  normal: string;
  bold: string;
  italics: string;
  bolditalics: string;
}

interface PdfMakeContent {
  text?: string;
  style?: string;
  ul?: string[];
  table?: {
    headerRows: number;
    dontBreakRows: boolean;
    widths: (string | number)[];
    body: { text: string; style?: string }[][];
  };
  layout?: string;
}

interface PdfMakeDefinition {
  pageSize: "A4";
  pageMargins: [number, number, number, number];
  info: { title: string; subject: string };
  defaultStyle: { font: string; fontSize: number };
  styles: Record<string, {
    fontSize?: number;
    bold?: boolean;
    italics?: boolean;
    color?: string;
    margin?: [number, number, number, number];
    fillColor?: string;
  }>;
  content: PdfMakeContent[];
}

interface PdfMakeRuntime {
  addFonts(fonts: Record<string, PdfMakeFontFamily>): void;
  createPdf(definitions: PdfMakeDefinition): {
    getBuffer(): Promise<Buffer>;
  };
  setLocalAccessPolicy(callback: (path: string) => boolean): void;
  setUrlAccessPolicy(callback: (url: string) => boolean): void;
}

const require = createRequire(import.meta.url);
const pdfmake: PdfMakeRuntime = require("pdfmake");

const robotoFonts: PdfMakeFontFamily = {
  normal: require.resolve("pdfmake/fonts/Roboto/Roboto-Regular.ttf"),
  bold: require.resolve("pdfmake/fonts/Roboto/Roboto-Medium.ttf"),
  italics: require.resolve("pdfmake/fonts/Roboto/Roboto-Italic.ttf"),
  bolditalics: require.resolve("pdfmake/fonts/Roboto/Roboto-MediumItalic.ttf")
};
pdfmake.addFonts({
  Roboto: robotoFonts
});
pdfmake.setLocalAccessPolicy((path) => Object.values(robotoFonts).includes(path));
pdfmake.setUrlAccessPolicy(() => false);

function createTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  valueWidth: number
) {
  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: headers.length === 2 ? ["*", valueWidth] : ["auto", "auto", "*", "auto"],
      body: [
        headers.map((text) => ({ text, style: "tableHeader" })),
        ...rows.map((row) => row.map((text) => ({ text })))
      ]
    },
    layout: "lightHorizontalLines"
  };
}

export class PdfPortfolioReportRenderer implements PortfolioPdfReportRenderer {
  async render(content: PortfolioReportDocumentContent): Promise<Uint8Array> {
    const definitions: PdfMakeDefinition = {
      pageSize: "A4",
      pageMargins: [40, 44, 40, 44],
      info: {
        title: content.title,
        subject: "Анализ инвестиционного портфеля"
      },
      defaultStyle: {
        font: "Roboto",
        fontSize: 9
      },
      styles: {
        title: {
          fontSize: 18,
          bold: true,
          color: "#174ea6",
          margin: [0, 0, 0, 10]
        },
        heading: {
          fontSize: 13,
          bold: true,
          color: "#202124",
          margin: [0, 14, 0, 6]
        },
        disclaimer: {
          fontSize: 9,
          italics: true,
          color: "#6b4f00",
          margin: [0, 6, 0, 10]
        },
        tableHeader: {
          bold: true,
          fillColor: "#eaf2f8"
        },
        metadata: {
          fontSize: 8,
          italics: true,
          color: "#5f6368",
          margin: [0, 14, 0, 0]
        }
      },
      content: [
        { text: content.title, style: "title" },
        { text: `Период: ${content.period}` },
        { text: content.disclaimer, style: "disclaimer" },
        { text: "Показатели", style: "heading" },
        createTable(
          ["Показатель", "Значение"],
          content.metrics.map(({ label, value }) => [label, value]),
          170
        ),
        { text: "Веса сценария на момент расчёта", style: "heading" },
        createTable(
          ["Актив", "Вес"],
          content.positions.length
            ? content.positions.map(({ ticker, weight }) => [ticker, weight])
            : [["Нет данных", "—"]],
          100
        ),
        { text: "Источники котировок", style: "heading" },
        content.quoteSources.length
          ? { ul: [...content.quoteSources] }
          : { text: "Источники не указаны." },
        ...(content.benchmarkDescription
          ? [
              { text: "Происхождение benchmark-ставки", style: "heading" },
              { text: content.benchmarkDescription },
              createTable(
                ["Дата фиксации", "Ставка, % годовых", "Источник", "Загружено"],
                content.benchmarkFixings.map((fixing) => [
                  fixing.effectiveDate,
                  fixing.annualRatePercent,
                  fixing.sourceUrl,
                  fixing.fetchedAt
                ]),
                140
              )
            ]
          : []),
        { text: "Детерминированная интерпретация", style: "heading" },
        { text: content.summary },
        { ul: [...content.risks] },
        { text: "Инвестиционные рекомендации автоматически не формируются." },
        {
          text: `ID анализа: ${content.analysisId}. Создано: ${content.createdAt}.`,
          style: "metadata"
        }
      ]
    };
    return pdfmake.createPdf(definitions).getBuffer();
  }
}
