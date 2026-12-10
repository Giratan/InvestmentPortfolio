import { Prisma, PrismaClient, ReportFormatName } from "@prisma/client";
import { InvalidStoredPortfolioReportError } from "../../application/portfolio/PortfolioReportErrors.js";
import type { PortfolioReportRepository } from "../../application/ports/PortfolioReportRepository.js";
import type {
  SaveDocxPortfolioReportInput,
  SaveHtmlPortfolioReportInput,
  SavePdfPortfolioReportInput,
  SavedDocxPortfolioReport,
  SavedHtmlPortfolioReport,
  SavedPdfPortfolioReport
} from "../../application/portfolio/PortfolioReportTypes.js";

function isJsonObject(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export class PrismaPortfolioReportRepository implements PortfolioReportRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async saveHtml(
    input: SaveHtmlPortfolioReportInput
  ): Promise<SavedHtmlPortfolioReport> {
    const report = await this.prisma.report.create({
      data: {
        analysis: { connect: { id: input.analysisId } },
        reportFormat: { connect: { name: ReportFormatName.HTML } },
        title: input.title,
        contentJson: {
          schemaVersion: 1,
          contentType: "text/html",
          html: input.html
        } satisfies Prisma.InputJsonObject
      },
      select: {
        id: true,
        analysisId: true,
        title: true,
        createdAt: true
      }
    });
    return {
      reportId: report.id,
      analysisId: report.analysisId,
      title: report.title,
      createdAt: report.createdAt.toISOString()
    };
  }

  async saveDocx(
    input: SaveDocxPortfolioReportInput
  ): Promise<SavedDocxPortfolioReport> {
    return this.saveBinary(
      input,
      ReportFormatName.DOCX,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
  }

  async savePdf(
    input: SavePdfPortfolioReportInput
  ): Promise<SavedPdfPortfolioReport> {
    return this.saveBinary(input, ReportFormatName.PDF, "application/pdf");
  }

  async findHtml(
    analysisId: string,
    reportId: string
  ): Promise<(SavedHtmlPortfolioReport & { html: string }) | null> {
    const report = await this.prisma.report.findFirst({
      where: {
        id: reportId,
        analysisId,
        reportFormat: { is: { name: ReportFormatName.HTML } }
      },
      select: {
        id: true,
        analysisId: true,
        title: true,
        createdAt: true,
        contentJson: true
      }
    });
    if (!report) {
      return null;
    }
    if (
      !report.contentJson ||
      !isJsonObject(report.contentJson) ||
      report.contentJson.schemaVersion !== 1 ||
      report.contentJson.contentType !== "text/html" ||
      typeof report.contentJson.html !== "string"
    ) {
      throw new InvalidStoredPortfolioReportError();
    }
    return {
      reportId: report.id,
      analysisId: report.analysisId,
      title: report.title,
      createdAt: report.createdAt.toISOString(),
      html: report.contentJson.html
    };
  }

  async findDocx(
    analysisId: string,
    reportId: string
  ): Promise<(SavedDocxPortfolioReport & { bytes: Uint8Array }) | null> {
    return this.findBinary(
      analysisId,
      reportId,
      ReportFormatName.DOCX,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
  }

  async findPdf(
    analysisId: string,
    reportId: string
  ): Promise<(SavedPdfPortfolioReport & { bytes: Uint8Array }) | null> {
    return this.findBinary(analysisId, reportId, ReportFormatName.PDF, "application/pdf");
  }

  private async saveBinary(
    input: SaveDocxPortfolioReportInput | SavePdfPortfolioReportInput,
    format: ReportFormatName,
    contentType: string
  ): Promise<SavedDocxPortfolioReport | SavedPdfPortfolioReport> {
    const report = await this.prisma.report.create({
      data: {
        analysis: { connect: { id: input.analysisId } },
        reportFormat: { connect: { name: format } },
        title: input.title,
        contentJson: {
          schemaVersion: 1,
          contentType,
          base64: Buffer.from(input.bytes).toString("base64")
        } satisfies Prisma.InputJsonObject
      },
      select: {
        id: true,
        analysisId: true,
        title: true,
        createdAt: true
      }
    });
    return {
      reportId: report.id,
      analysisId: report.analysisId,
      title: report.title,
      createdAt: report.createdAt.toISOString()
    };
  }

  private async findBinary(
    analysisId: string,
    reportId: string,
    format: ReportFormatName,
    contentType: string
  ): Promise<(
    (SavedDocxPortfolioReport | SavedPdfPortfolioReport) & { bytes: Uint8Array }
  ) | null> {
    const report = await this.prisma.report.findFirst({
      where: {
        id: reportId,
        analysisId,
        reportFormat: { is: { name: format } }
      },
      select: {
        id: true,
        analysisId: true,
        title: true,
        createdAt: true,
        contentJson: true
      }
    });
    if (!report) {
      return null;
    }
    if (
      !report.contentJson ||
      !isJsonObject(report.contentJson) ||
      report.contentJson.schemaVersion !== 1 ||
      report.contentJson.contentType !== contentType ||
      typeof report.contentJson.base64 !== "string"
    ) {
      throw new InvalidStoredPortfolioReportError();
    }

    const bytes = Buffer.from(report.contentJson.base64, "base64");
    if (bytes.length === 0 || bytes.toString("base64") !== report.contentJson.base64) {
      throw new InvalidStoredPortfolioReportError();
    }
    return {
      reportId: report.id,
      analysisId: report.analysisId,
      title: report.title,
      createdAt: report.createdAt.toISOString(),
      bytes
    };
  }
}
