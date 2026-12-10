const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Investment Portfolio API",
    version: "1.0.0",
    description: "Server API for investment portfolio analysis. Versioned endpoints live under /api/v1; the unversioned /api prefix is a deprecated alias kept for compatibility. Error responses use the ApiError envelope and every response carries an X-Request-Id header."
  },
  servers: [{ url: "/" }],
  paths: {
    "/api/health/live": {
      get: {
        summary: "Liveness probe - process is up",
        responses: {
          "200": {
            description: "Process is alive"
          }
        }
      }
    },
    "/api/health/ready": {
      get: {
        summary: "Readiness probe - dependencies reachable",
        responses: {
          "200": {
            description: "Service is ready to accept traffic"
          },
          "503": {
            description: "A required dependency is unavailable"
          }
        }
      }
    },
    "/api/v1/auth/csrf-token": {
      get: {
        summary: "Get a CSRF token for authentication requests",
        responses: {
          "200": {
            description: "CSRF token and anonymous session cookie",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CsrfToken" }
              }
            }
          }
        }
      }
    },
    "/api/v1/auth/register": {
      post: {
        summary: "Register an investor account",
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/RegisterRequest" }
            }
          }
        },
        responses: {
          "201": {
            description: "Investor account created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuthenticatedUserResponse" }
              }
            }
          },
          "400": { description: "Invalid registration details" },
          "403": { description: "Missing or invalid CSRF token" },
          "409": { description: "Email is already registered" },
          "429": { description: "Registration rate limit exceeded" }
        }
      }
    },
    "/api/v1/auth/login": {
      post: {
        summary: "Authenticate and create a server-side session",
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LoginRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Authenticated; returns a rotated CSRF token",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/LoginResponse" }
              }
            }
          },
          "400": { description: "Invalid login details" },
          "401": { description: "Email or password is incorrect" },
          "403": { description: "Missing or invalid CSRF token" },
          "429": { description: "Login rate limit exceeded" }
        }
      }
    },
    "/api/v1/auth/me": {
      get: {
        summary: "Get the current authenticated user",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": {
            description: "Current user and role",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuthenticatedUserResponse" }
              }
            }
          },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/auth/logout": {
      post: {
        summary: "Destroy the current server-side session",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        responses: {
          "204": { description: "Session destroyed" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" }
        }
      }
    },
    "/api/v1/audit-events": {
      get: {
        summary: "List audit events (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
          { name: "cursor", in: "query", schema: { type: "string" } },
          { name: "userId", in: "query", schema: { type: "string" } },
          { name: "action", in: "query", schema: { type: "string", pattern: "^[A-Z][A-Z0-9_]{1,63}$" } },
          { name: "entityType", in: "query", schema: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9]{1,31}$" } },
          { name: "from", in: "query", schema: { type: "string", format: "date" } },
          { name: "through", in: "query", schema: { type: "string", format: "date" } }
        ],
        responses: {
          "200": {
            description: "Audit events newest first",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuditEventPage" }
              }
            }
          },
          "400": { description: "Invalid audit event query" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required" }
        }
      }
    },
    "/api/v1/activity-events/insights": {
      get: {
        summary: "Aggregated activity and portfolio statistics with an AI-assisted narrative",
        security: [{ sessionCookie: [] }],
        description:
          "Aggregates the authenticated user's portfolios, completed analyses and own audit events (up to 1000 newest events), then produces a narrative. With AI_PROVIDER=ollama the narrative is generated by the local model and marked source=external; otherwise a deterministic factual summary is returned. Recommendations always end with a non-advisory disclaimer.",
        responses: {
          "200": {
            description: "User activity insights",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/UserActivityInsights" }
              }
            }
          },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/activity-events": {
      get: {
        summary: "List the authenticated user's own activity events",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
          { name: "cursor", in: "query", schema: { type: "string" } },
          { name: "action", in: "query", schema: { type: "string", pattern: "^[A-Z][A-Z0-9_]{1,63}$" } },
          { name: "entityType", in: "query", schema: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9]{1,31}$" } },
          { name: "from", in: "query", schema: { type: "string", format: "date" } },
          { name: "through", in: "query", schema: { type: "string", format: "date" } }
        ],
        responses: {
          "200": {
            description: "Own activity events newest first; the userId filter is always forced to the session user",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuditEventPage" }
              }
            }
          },
          "400": { description: "Invalid activity query" },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/users": {
      get: {
        summary: "List users (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
          { name: "cursor", in: "query", schema: { type: "string" } },
          { name: "search", in: "query", schema: { type: "string", maxLength: 191 } },
          { name: "role", in: "query", schema: { type: "string", enum: ["INVESTOR", "ADMIN"] } },
          { name: "isActive", in: "query", schema: { type: "string", enum: ["true", "false"] } }
        ],
        responses: {
          "200": {
            description: "Users ordered by email",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AdminUserPage" }
              }
            }
          },
          "400": { description: "Invalid user search parameters" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required" }
        }
      },
      post: {
        summary: "Create a user account (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateUserRequest" }
            }
          }
        },
        responses: {
          "201": {
            description: "User account created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AdminUserResponse" }
              }
            }
          },
          "400": { description: "Invalid user details" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing CSRF token or insufficient role" },
          "409": { description: "Email is already registered" }
        }
      }
    },
    "/api/v1/users/{id}": {
      patch: {
        summary: "Update a user role, status or display name (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/UpdateUserRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "User updated",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AdminUserResponse" }
              }
            }
          },
          "400": { description: "Invalid update or self-demotion attempt" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing CSRF token or insufficient role" },
          "404": { description: "User was not found" }
        }
      }
    },
    "/api/v1/catalog/asset-types": {
      get: {
        summary: "List supported asset types",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": {
            description: "Supported asset types",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AssetTypeList" }
              }
            }
          },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/catalog/currencies": {
      get: {
        summary: "List currencies",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": {
            description: "Currencies",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CurrencyList" }
              }
            }
          }
        }
      },
      post: {
        summary: "Create a currency (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateCurrencyRequest" }
            }
          }
        },
        responses: {
          "201": {
            description: "Currency created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CurrencyResponse" }
              }
            }
          },
          "400": { description: "Invalid currency details" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "409": { description: "Currency code already exists" }
        }
      }
    },
    "/api/v1/catalog/sectors": {
      get: {
        summary: "List sectors",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": {
            description: "Sectors",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SectorList" }
              }
            }
          }
        }
      },
      post: {
        summary: "Create a sector (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateSectorRequest" }
            }
          }
        },
        responses: {
          "201": {
            description: "Sector created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SectorResponse" }
              }
            }
          },
          "400": { description: "Invalid sector details" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "409": { description: "Sector already exists" }
        }
      }
    },
    "/api/v1/catalog/assets": {
      get: {
        summary: "Search and page through assets",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "search", in: "query", schema: { type: "string", maxLength: 64 } },
          { name: "includeInactive", in: "query", schema: { type: "boolean" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
          { name: "cursor", in: "query", schema: { type: "string" } }
        ],
        responses: {
          "200": {
            description: "Matching assets and optional cursor for the next page",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AssetList" }
              }
            }
          },
          "400": { description: "Invalid search parameters" },
          "401": { description: "Authentication required" },
          "403": { description: "Only administrators can include inactive assets" }
        }
      },
      post: {
        summary: "Create an asset (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateAssetRequest" }
            }
          }
        },
        responses: {
          "201": {
            description: "Asset created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AssetResponse" }
              }
            }
          },
          "400": { description: "Invalid asset details" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "404": { description: "A referenced type, currency or sector was not found" },
          "409": { description: "Ticker already exists for this currency" }
        }
      }
    },
    "/api/v1/catalog/assets/{id}/active": {
      patch: {
        summary: "Activate or deactivate an asset (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SetAssetActiveRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Asset status updated",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AssetResponse" }
              }
            }
          },
          "400": { description: "Invalid asset status request" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "404": { description: "Asset not found" }
        }
      }
    },
    "/api/v1/portfolios": {
      get: {
        summary: "List the authenticated user's portfolios",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": {
            description: "Portfolios owned by the current user",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PortfolioList" }
              }
            }
          },
          "401": { description: "Authentication required" }
        }
      },
      post: {
        summary: "Create a portfolio and its complete position set",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/PortfolioWriteRequest" }
            }
          }
        },
        responses: {
          "201": {
            description: "Portfolio created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PortfolioResponse" }
              }
            }
          },
          "400": { description: "Invalid portfolio details or weights" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" },
          "404": { description: "Currency or active asset was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analyses": {
      get: {
        summary: "List completed analyses for an owned portfolio",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 }
          },
          {
            name: "cursor",
            in: "query",
            required: false,
            schema: { type: "string", minLength: 1, maxLength: 191 }
          }
        ],
        responses: {
          "200": {
            description: "A page of completed portfolio analysis snapshots, newest first",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PortfolioAnalysisList" }
              }
            }
          },
          "400": { description: "Invalid limit or unknown cursor" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/html": {
      post: {
        summary: "Generate and download an HTML report from a saved analysis",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "analysisId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        responses: {
          "201": {
            description: "HTML report generated from the immutable analysis snapshot and stored in the report archive",
            headers: {
              "Content-Disposition": {
                schema: { type: "string" },
                description: "Attachment filename for the generated HTML document."
              },
              "X-Report-Id": {
                schema: { type: "string" },
                description: "Identifier of the persisted report."
              }
            },
            content: {
              "text/html": {
                schema: { type: "string", format: "binary" }
              }
            }
          },
          "400": { description: "Invalid portfolio or analysis ID" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" },
          "404": { description: "Portfolio or completed analysis was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/docx": {
      post: {
        summary: "Generate and download an archived DOCX report",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "analysisId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        responses: {
          "201": {
            description: "DOCX report generated from the immutable analysis snapshot and stored in the report archive",
            headers: {
              "Content-Disposition": { schema: { type: "string" } },
              "X-Report-Id": { schema: { type: "string" } }
            },
            content: {
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
                schema: { type: "string", format: "binary" }
              }
            }
          },
          "400": { description: "Invalid portfolio or analysis ID" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" },
          "404": { description: "Portfolio or completed analysis was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/pdf": {
      post: {
        summary: "Generate and download an archived PDF report",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "analysisId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        responses: {
          "201": {
            description: "PDF report generated from the immutable analysis snapshot and stored in the report archive",
            headers: {
              "Content-Disposition": { schema: { type: "string" } },
              "X-Report-Id": { schema: { type: "string" } }
            },
            content: {
              "application/pdf": {
                schema: { type: "string", format: "binary" }
              }
            }
          },
          "400": { description: "Invalid portfolio or analysis ID" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" },
          "404": { description: "Portfolio or completed analysis was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/{reportId}": {
      get: {
        summary: "Download a previously generated HTML analysis report",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "analysisId", in: "path", required: true, schema: { type: "string" } },
          { name: "reportId", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": {
            description: "Archived HTML report attachment",
            headers: {
              "Content-Disposition": { schema: { type: "string" } },
              "X-Report-Id": { schema: { type: "string" } }
            },
            content: {
              "text/html": {
                schema: { type: "string", format: "binary" }
              }
            }
          },
          "400": { description: "Invalid portfolio, analysis or report ID" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio, completed analysis or report was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/docx": {
      get: {
        summary: "Download a previously generated DOCX analysis report",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "analysisId", in: "path", required: true, schema: { type: "string" } },
          { name: "reportId", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": {
            description: "Archived DOCX report attachment",
            headers: {
              "Content-Disposition": { schema: { type: "string" } },
              "X-Report-Id": { schema: { type: "string" } }
            },
            content: {
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
                schema: { type: "string", format: "binary" }
              }
            }
          },
          "400": { description: "Invalid portfolio, analysis or report ID" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio, completed analysis or report was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/pdf": {
      get: {
        summary: "Download a previously generated PDF analysis report",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "analysisId", in: "path", required: true, schema: { type: "string" } },
          { name: "reportId", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": {
            description: "Archived PDF report attachment",
            headers: {
              "Content-Disposition": { schema: { type: "string" } },
              "X-Report-Id": { schema: { type: "string" } }
            },
            content: {
              "application/pdf": {
                schema: { type: "string", format: "binary" }
              }
            }
          },
          "400": { description: "Invalid portfolio, analysis or report ID" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio, completed analysis or report was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}": {
      get: {
        summary: "Get an owned portfolio",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "Portfolio and current positions",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PortfolioResponse" }
              }
            }
          },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio was not found" }
        }
      },
      put: {
        summary: "Replace an owned portfolio and its complete position set",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/PortfolioWriteRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Portfolio updated",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PortfolioResponse" }
              }
            }
          },
          "400": { description: "Invalid portfolio details or weights" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" },
          "404": { description: "Portfolio, currency or active asset was not found" }
        }
      },
      delete: {
        summary: "Soft-delete an owned portfolio",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        responses: {
          "204": { description: "Portfolio soft-deleted" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" },
          "404": { description: "Portfolio was not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/analysis": {
      post: {
        summary: "Calculate a fixed-weight portfolio scenario",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/PortfolioAnalysisRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "A completed fixed-weight scenario saved as an immutable analysis snapshot. Manual rates remain supported; benchmark mode stores the applied fixing provenance.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PortfolioAnalysisResponse" }
              }
            }
          },
          "400": { description: "Invalid date range or risk-free-rate mode/assumption" },
          "401": { description: "Authentication required" },
          "403": { description: "Missing or invalid CSRF token" },
          "404": { description: "Portfolio was not found" },
          "422": { description: "Unsupported currency, missing/stale benchmark rates, fewer than 253 synchronized quote dates, currency mismatch, or quote dates that do not align across assets" }
        }
      }
    },
    "/api/v1/market-data/benchmark-rates/{currencyCode}": {
      get: {
        summary: "List stored official benchmark rates (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          {
            name: "currencyCode",
            in: "path",
            required: true,
            schema: { type: "string", enum: ["RUB", "USD", "EUR"] }
          },
          {
            name: "from",
            in: "query",
            required: true,
            schema: { type: "string", format: "date" }
          },
          {
            name: "through",
            in: "query",
            required: true,
            schema: { type: "string", format: "date" }
          }
        ],
        responses: {
          "200": {
            description: "Stored benchmark-rate observations in ascending effective-date order",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/BenchmarkRateList" }
              }
            }
          },
          "400": { description: "Unsupported currency or invalid date range" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required" }
        }
      }
    },
    "/api/v1/market-data/benchmark-rates/{currencyCode}/sync": {
      post: {
        summary: "Synchronize official benchmark rates (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          {
            name: "currencyCode",
            in: "path",
            required: true,
            schema: { type: "string", enum: ["RUB", "USD", "EUR"] }
          },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/BenchmarkRateRangeRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Source observations validated and stored idempotently",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/BenchmarkRateSyncResult" }
              }
            }
          },
          "400": { description: "Unsupported currency or invalid date range" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "422": { description: "No rate observations were returned for this range" },
          "502": { description: "Official source unavailable or returned invalid data" }
        }
      }
    },
    "/api/v1/market-data/assets/{assetId}/quotes": {
      get: {
        summary: "Get historical quotes for analysis",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "assetId", in: "path", required: true, schema: { type: "string" } },
          {
            name: "from",
            in: "query",
            required: true,
            schema: { type: "string", format: "date" }
          },
          {
            name: "through",
            in: "query",
            required: true,
            schema: { type: "string", format: "date" }
          }
        ],
        responses: {
          "200": {
            description: "Historical quotes in ascending trade-date order",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HistoricalQuoteList" }
              }
            }
          },
          "400": { description: "Invalid date range" },
          "401": { description: "Authentication required" },
          "404": { description: "Asset not found" }
        }
      }
    },
    "/api/v1/market-data/assets/{assetId}/quotes/coverage": {
      get: {
        summary: "Get quote coverage for an asset across shared and private sources",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "assetId", in: "path", required: true, schema: { type: "string" } },
          { name: "from", in: "query", required: true, schema: { type: "string", format: "date" } },
          { name: "through", in: "query", required: true, schema: { type: "string", format: "date" } }
        ],
        responses: {
          "200": {
            description: "Covered trading dates per source contour plus analysis readiness",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/QuoteCoverageResponse" }
              }
            }
          },
          "400": { description: "Invalid range" },
          "401": { description: "Authentication required" },
          "404": { description: "Asset not found" }
        }
      }
    },
    "/api/v1/market-data/assets/{assetId}/quotes/fetch": {
      post: {
        summary: "Fetch daily quotes from enabled providers by priority (authenticated)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "assetId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" },
          { $ref: "#/components/parameters/IdempotencyKey" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ProviderQuoteFetchRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Per-source fetch outcomes and total imported quotes",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ProviderQuoteFetchResponse" }
              }
            }
          },
          "400": { description: "Invalid request or no eligible provider configured" },
          "401": { description: "Authentication required" },
          "403": { description: "CSRF token invalid" },
          "404": { description: "Asset not found" },
          "409": { description: "Idempotency key conflict" },
          "422": { description: "Stored idempotent response references missing data" }
        }
      }
    },
    "/api/v1/market-data/assets/{assetId}/quotes/import": {
      post: {
        summary: "Import or refresh historical quotes (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "assetId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/HistoricalQuoteImportRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Quotes stored; existing asset/date entries are updated",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HistoricalQuoteList" }
              }
            }
          },
          "400": { description: "Invalid quote values or request body" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "404": { description: "Asset not found" }
        }
      }
    },
    "/api/v1/assets/{assetId}/private-quotes/preview": {
      post: {
        summary: "Validate a private historical quote CSV without storing it",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "assetId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "text/csv": {
              schema: { $ref: "#/components/schemas/PrivateQuoteCsvRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "CSV validation result and up to ten sample rows; no data is stored",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PrivateQuoteCsvPreview" }
              }
            }
          },
          "400": { description: "Invalid request body" },
          "401": { description: "Authentication required" },
          "403": { description: "CSRF token invalid" }
        }
      }
    },
    "/api/v1/assets/{assetId}/private-quotes/import": {
      post: {
        summary: "Import private historical quotes from a CSV file",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "assetId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "text/csv": {
              schema: { $ref: "#/components/schemas/PrivateQuoteCsvRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Validated quotes stored for the authenticated user; same-date imports update that user's rows",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PrivateHistoricalQuoteList" }
              }
            }
          },
          "400": { description: "CSV is malformed or contains invalid quote rows" },
          "401": { description: "Authentication required" },
          "403": { description: "CSRF token invalid" },
          "404": { description: "Asset not found" }
        }
      }
    },
    "/api/v1/market-data/sources": {
      get: {
        summary: "List configured market data providers (administrator only)",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": {
            description: "Provider configuration without credential values",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/MarketDataProviderList" }
              }
            }
          },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required" }
        }
      },
      post: {
        summary: "Add a disabled market data provider (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateMarketDataProviderRequest" }
            }
          }
        },
        responses: {
          "201": {
            description: "Provider created but not enabled until its mapping is approved",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/MarketDataProviderResponse" }
              }
            }
          },
          "400": { description: "Invalid provider details" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "409": { description: "Provider code already exists" }
        }
      }
    },
    "/api/v1/market-data/sources/{id}": {
      patch: {
        summary: "Edit or approve a provider mapping (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/UpdateMarketDataProviderRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Provider updated",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/MarketDataProviderResponse" }
              }
            }
          },
          "400": { description: "Invalid configuration or unapproved mapping" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "404": { description: "Provider not found" }
        }
      }
    },
    "/api/v1/market-data/sources/{id}/mapping-suggestions": {
      post: {
        summary: "Suggest quote field mappings from a sample response (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/MarketDataMappingSampleRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Deterministic mapping suggestions requiring administrator approval",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/MarketDataMappingSuggestionResponse" }
              }
            }
          },
          "400": { description: "Invalid or oversized sample response" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "404": { description: "Provider not found" }
        }
      }
    },
    "/api/v1/market-data/sources/{id}/historical-quotes/import": {
      post: {
        summary: "Import daily OHLCV history from a configured provider (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" },
          { $ref: "#/components/parameters/IdempotencyKey" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/HistoricalQuoteProviderImportRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Quotes fetched and upserted with provider provenance",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HistoricalQuoteProviderImportResponse" }
              }
            }
          },
          "400": { description: "Invalid request, range or quote data" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "404": { description: "Provider or asset not found" },
          "409": { description: "Idempotency key reused with a different payload or in flight" },
          "422": { description: "Stored idempotent response references missing data" },
          "502": { description: "Provider fetch failed" }
        }
      }
    },
    "/api/v1/portfolios/{id}/trades": {
      get: {
        summary: "List portfolio trades (cursor pagination)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 } },
          { name: "cursor", in: "query", schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Trade page" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      },
      post: {
        summary: "Execute a BUY/SELL trade settled against portfolio invested amount (FX snapshot recorded)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" },
          { $ref: "#/components/parameters/IdempotencyKey" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["assetId", "side", "quantity", "price"],
                properties: {
                  assetId: { type: "string" },
                  side: { type: "string", enum: ["BUY", "SELL"] },
                  quantity: { type: "string" },
                  price: { type: "string" },
                  fee: { type: "string" },
                  executedAt: { type: "string", format: "date-time" }
                }
              }
            }
          }
        },
        responses: {
          "201": { description: "Trade executed" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" },
          "422": { description: "Asset not in portfolio, insufficient funds/quantity, or missing exchange rate" }
        }
      }
    },
    "/api/v1/portfolios/{id}/valuation": {
      get: {
        summary: "Get portfolio valuation: market value, cost basis and unrealized P&L per position",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Portfolio valuation" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/rebalancing": {
      get: {
        summary: "Get rebalancing plan: weight drift vs target allocation and suggested trades",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Rebalancing plan" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/benchmark": {
      get: {
        summary: "Compare portfolio return against the official benchmark rate for its currency",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Benchmark comparison" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/tax-report": {
      get: {
        summary: "Get tax report: trades with realized P&L, dividends and portfolio cash flows for a period",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "from", in: "query", required: false, schema: { type: "string", format: "date" } },
          { name: "through", in: "query", required: false, schema: { type: "string", format: "date" } }
        ],
        responses: {
          "200": { description: "Tax report" },
          "400": { description: "Invalid period" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/tax-report/export": {
      get: {
        summary: "Export tax report trades as CSV (max 5000 rows)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "from", in: "query", required: false, schema: { type: "string", format: "date" } },
          { name: "through", in: "query", required: false, schema: { type: "string", format: "date" } }
        ],
        responses: {
          "200": { description: "CSV tax report" },
          "400": { description: "Invalid period" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      }
    },
    "/api/v1/portfolios/{id}/trades/export": {
      get: {
        summary: "Export portfolio trades as CSV (max 5000 rows)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "CSV trades report" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      }
    },
    "/api/v1/corporate-actions": {
      get: {
        summary: "List corporate actions (dividends, splits) with filters",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Corporate action list" },
          "401": { description: "Authentication required" }
        }
      },
      post: {
        summary: "Create a corporate action (admin only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        responses: {
          "201": { description: "Corporate action created" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "403": { description: "Admin role required" }
        }
      }
    },
    "/api/v1/corporate-actions/{id}": {
      delete: {
        summary: "Delete a corporate action (admin only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "204": { description: "Deleted" },
          "401": { description: "Authentication required" },
          "403": { description: "Admin role required" },
          "404": { description: "Not found" }
        }
      }
    },
    "/api/v1/corporate-actions/portfolios/{portfolioId}/dividends": {
      get: {
        summary: "Get upcoming dividends, expected amounts and yield on cost per position",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "portfolioId", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Portfolio dividends summary" },
          "401": { description: "Authentication required" },
          "404": { description: "Portfolio not found" }
        }
      }
    },
    "/api/v1/watchlists": {
      get: {
        summary: "List the user's watchlists with latest prices",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Watchlist list" },
          "401": { description: "Authentication required" }
        }
      },
      post: {
        summary: "Create a watchlist",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        responses: {
          "201": { description: "Watchlist created" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/watchlists/{id}": {
      get: {
        summary: "Get a watchlist with items and latest prices",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Watchlist" },
          "401": { description: "Authentication required" },
          "404": { description: "Watchlist not found" }
        }
      },
      put: {
        summary: "Rename a watchlist",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Watchlist updated" },
          "401": { description: "Authentication required" },
          "404": { description: "Watchlist not found" }
        }
      },
      delete: {
        summary: "Delete a watchlist",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "204": { description: "Deleted" },
          "401": { description: "Authentication required" },
          "404": { description: "Watchlist not found" }
        }
      }
    },
    "/api/v1/watchlists/{id}/items": {
      post: {
        summary: "Add an asset to a watchlist",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "201": { description: "Item added" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "404": { description: "Watchlist not found" }
        }
      }
    },
    "/api/v1/watchlists/{id}/items/{itemId}": {
      delete: {
        summary: "Remove an item from a watchlist",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "itemId", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "204": { description: "Removed" },
          "401": { description: "Authentication required" },
          "404": { description: "Item not found" }
        }
      }
    },
    "/api/v1/goals": {
      get: {
        summary: "List financial goals with progress",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Goal list" },
          "401": { description: "Authentication required" }
        }
      },
      post: {
        summary: "Create a financial goal",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        responses: {
          "201": { description: "Goal created" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/goals/{id}": {
      get: {
        summary: "Get a goal with progress",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Goal" },
          "401": { description: "Authentication required" },
          "404": { description: "Goal not found" }
        }
      },
      put: {
        summary: "Update a goal",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Goal updated" },
          "401": { description: "Authentication required" },
          "404": { description: "Goal not found" }
        }
      },
      delete: {
        summary: "Delete a goal",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "204": { description: "Deleted" },
          "401": { description: "Authentication required" },
          "404": { description: "Goal not found" }
        }
      }
    },
    "/api/v1/notifications": {
      get: {
        summary: "List notifications with unread count",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Notification list" },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/notifications/generate": {
      post: {
        summary: "Generate pending notifications lazily (e.g. upcoming dividends)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        responses: {
          "200": { description: "Number of notifications generated" },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/notifications/read-all": {
      post: {
        summary: "Mark all notifications as read",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        responses: {
          "200": { description: "Count of marked notifications" },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/notifications/{id}/read": {
      post: {
        summary: "Mark a notification as read",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { name: "id", in: "path", required: true, schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Notification marked read" },
          "401": { description: "Authentication required" },
          "404": { description: "Notification not found" }
        }
      }
    },
    "/api/v1/accounts/statement/export": {
      get: {
        summary: "Export account statement as CSV",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "CSV statement (max 5000 transactions)" },
          "401": { description: "Authentication required" },
          "404": { description: "Account not found" }
        }
      }
    },
    "/api/v1/accounts": {
      get: {
        summary: "Get the authenticated user's account",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Account view" },
          "401": { description: "Authentication required" },
          "404": { description: "Account not found" }
        }
      },
      post: {
        summary: "Create the user's single-currency account",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currencyCode"],
                properties: { currencyCode: { type: "string", minLength: 3, maxLength: 3 } }
              }
            }
          }
        },
        responses: {
          "201": { description: "Account created" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "409": { description: "Account already exists" }
        }
      }
    },
    "/api/v1/accounts/statement": {
      get: {
        summary: "Get account statement with recent transactions",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Account and transaction list" },
          "401": { description: "Authentication required" },
          "404": { description: "Account not found" }
        }
      }
    },
    "/api/v1/accounts/transactions": {
      get: {
        summary: "List account transactions (cursor pagination)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 } },
          { name: "cursor", in: "query", schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Transaction page" },
          "401": { description: "Authentication required" },
          "404": { description: "Account not found" }
        }
      }
    },
    "/api/v1/accounts/ledger": {
      get: {
        summary: "List account ledger entries",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500 } },
          { name: "cursor", in: "query", schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Ledger entries" },
          "401": { description: "Authentication required" },
          "404": { description: "Account not found" }
        }
      }
    },
    "/api/v1/accounts/cards": {
      get: {
        summary: "List the user's payment cards (masked)",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Payment cards" },
          "401": { description: "Authentication required" }
        }
      },
      post: {
        summary: "Register a payment card (test mode; Luhn-validated, PAN never stored)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["pan"],
                properties: {
                  pan: { type: "string" },
                  holderName: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "201": { description: "Card registered" },
          "400": { description: "Invalid card number" },
          "401": { description: "Authentication required" }
        }
      }
    },
    "/api/v1/accounts/cards/{cardId}": {
      delete: {
        summary: "Block a payment card",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "cardId", in: "path", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/CsrfToken" }
        ],
        responses: {
          "200": { description: "Card blocked" },
          "401": { description: "Authentication required" },
          "404": { description: "Card not found" }
        }
      }
    },
    "/api/v1/accounts/deposits": {
      post: {
        summary: "Deposit funds from a test payment card",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { $ref: "#/components/parameters/IdempotencyKey" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["cardId", "amount"],
                properties: {
                  cardId: { type: "string" },
                  amount: { type: "string", description: "Decimal amount in account currency" }
                }
              }
            }
          }
        },
        responses: {
          "201": { description: "Deposit completed" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "402": { description: "Card declined" },
          "404": { description: "Account or card not found" },
          "409": { description: "Card blocked or idempotency conflict" },
          "422": { description: "Live payments unsupported or invalid amount" }
        }
      }
    },
    "/api/v1/accounts/withdrawals": {
      post: {
        summary: "Withdraw funds to a test payment card",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { $ref: "#/components/parameters/IdempotencyKey" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["amount"],
                properties: {
                  cardId: { type: "string" },
                  amount: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "201": { description: "Withdrawal completed" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "404": { description: "Account not found" },
          "409": { description: "Card blocked or idempotency conflict" },
          "422": { description: "Insufficient funds or live payments unsupported" }
        }
      }
    },
    "/api/v1/accounts/portfolio-transfers": {
      post: {
        summary: "Move funds between account balance and portfolio invested amount (FX snapshot recorded)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { $ref: "#/components/parameters/CsrfToken" },
          { $ref: "#/components/parameters/IdempotencyKey" }
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["portfolioId", "direction", "amount"],
                properties: {
                  portfolioId: { type: "string" },
                  direction: { type: "string", enum: ["TO_PORTFOLIO", "FROM_PORTFOLIO"] },
                  amount: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "201": { description: "Transfer completed" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "404": { description: "Account or portfolio not found" },
          "422": { description: "Insufficient funds or missing exchange rate" }
        }
      }
    },
    "/api/v1/currency-rates": {
      get: {
        summary: "List exchange rates (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "baseCurrencyCode", in: "query", schema: { type: "string" } },
          { name: "quoteCurrencyCode", in: "query", schema: { type: "string" } },
          { name: "from", in: "query", schema: { type: "string", format: "date" } },
          { name: "through", in: "query", schema: { type: "string", format: "date" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500 } }
        ],
        responses: {
          "200": { description: "Exchange rates" },
          "400": { description: "Invalid query" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required" }
        }
      },
      post: {
        summary: "Upsert a manual exchange rate fixing (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["baseCurrencyCode", "quoteCurrencyCode", "rate"],
                properties: {
                  baseCurrencyCode: { type: "string" },
                  quoteCurrencyCode: { type: "string" },
                  rate: { type: "string" },
                  rateDate: { type: "string", format: "date" }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Rate stored" },
          "400": { description: "Invalid request" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" }
        }
      }
    },
    "/api/v1/currency-rates/sync": {
      post: {
        summary: "Sync today's exchange-rate fixings from the Central Bank of Russia (administrator only)",
        security: [{ sessionCookie: [] }],
        parameters: [{ $ref: "#/components/parameters/CsrfToken" }],
        responses: {
          "200": { description: "Fixings fetched and stored with CBR provenance" },
          "401": { description: "Authentication required" },
          "403": { description: "Administrator role required or CSRF token invalid" },
          "502": { description: "Official source unavailable or returned invalid data" }
        }
      }
    }
  },
  components: {
    securitySchemes: {
      sessionCookie: {
        type: "apiKey",
        in: "cookie",
        name: "investment.sid",
        description: "Production uses the __Host-investment.sid cookie name."
      }
    },
    parameters: {
      CsrfToken: {
        name: "x-csrf-token",
        in: "header",
        required: true,
        schema: { type: "string" },
        description: "Token obtained from GET /api/auth/csrf-token."
      },
      RequestId: {
        name: "x-request-id",
        in: "header",
        required: false,
        schema: { type: "string", maxLength: 128 },
        description: "Optional client correlation ID; echoed back on the response when valid, otherwise a server-generated UUID is used."
      },
      IdempotencyKey: {
        name: "idempotency-key",
        in: "header",
        required: false,
        schema: { type: "string", minLength: 1, maxLength: 128 },
        description: "Optional idempotency key. Repeating a request with the same key replays the stored response instead of re-executing the operation (supported on analysis and import endpoints)."
      }
    },
    schemas: {
      CsrfToken: {
        type: "object",
        required: ["csrfToken"],
        properties: { csrfToken: { type: "string" } }
      },
      RegisterRequest: {
        type: "object",
        additionalProperties: false,
        required: ["email", "password", "displayName"],
        properties: {
          email: { type: "string", format: "email", maxLength: 254 },
          password: { type: "string", minLength: 12, maxLength: 128 },
          displayName: { type: "string", minLength: 1, maxLength: 100 }
        }
      },
      LoginRequest: {
        type: "object",
        additionalProperties: false,
        required: ["email", "password"],
        properties: {
          email: { type: "string", format: "email", maxLength: 254 },
          password: { type: "string", minLength: 1, maxLength: 128 }
        }
      },
      AuthenticatedUser: {
        type: "object",
        required: ["id", "email", "displayName", "role"],
        properties: {
          id: { type: "string" },
          email: { type: "string", format: "email" },
          displayName: { type: "string" },
          role: { type: "string", enum: ["INVESTOR", "ADMIN"] }
        }
      },
      AuthenticatedUserResponse: {
        type: "object",
        required: ["user"],
        properties: {
          user: { $ref: "#/components/schemas/AuthenticatedUser" }
        }
      },
      LoginResponse: {
        type: "object",
        required: ["user", "csrfToken"],
        properties: {
          user: { $ref: "#/components/schemas/AuthenticatedUser" },
          csrfToken: { type: "string" }
        }
      },
      CreateCurrencyRequest: {
        type: "object",
        additionalProperties: false,
        required: ["code", "name"],
        properties: {
          code: { type: "string", pattern: "^[A-Za-z]{3}$" },
          name: { type: "string", minLength: 1, maxLength: 191 }
        }
      },
      Currency: {
        type: "object",
        required: ["id", "code", "name"],
        properties: {
          id: { type: "string" },
          code: { type: "string" },
          name: { type: "string" }
        }
      },
      CurrencyList: {
        type: "object",
        required: ["items"],
        properties: {
          items: { type: "array", items: { $ref: "#/components/schemas/Currency" } }
        }
      },
      CurrencyResponse: {
        type: "object",
        required: ["item"],
        properties: { item: { $ref: "#/components/schemas/Currency" } }
      },
      CreateSectorRequest: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: { name: { type: "string", minLength: 1, maxLength: 191 } }
      },
      Sector: {
        type: "object",
        required: ["id", "name"],
        properties: {
          id: { type: "string" },
          name: { type: "string" }
        }
      },
      SectorList: {
        type: "object",
        required: ["items"],
        properties: {
          items: { type: "array", items: { $ref: "#/components/schemas/Sector" } }
        }
      },
      SectorResponse: {
        type: "object",
        required: ["item"],
        properties: { item: { $ref: "#/components/schemas/Sector" } }
      },
      AssetType: {
        type: "object",
        required: ["id", "name"],
        properties: {
          id: { type: "string" },
          name: { type: "string", enum: ["STOCK", "BOND", "ETF", "FUND", "OTHER"] }
        }
      },
      AssetTypeList: {
        type: "object",
        required: ["items"],
        properties: {
          items: { type: "array", items: { $ref: "#/components/schemas/AssetType" } }
        }
      },
      CreateAssetRequest: {
        type: "object",
        additionalProperties: false,
        required: ["ticker", "name", "assetType", "currencyId"],
        properties: {
          ticker: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$" },
          name: { type: "string", minLength: 1, maxLength: 191 },
          externalCode: { type: "string", maxLength: 64 },
          assetType: { type: "string", enum: ["STOCK", "BOND", "ETF", "FUND", "OTHER"] },
          currencyId: { type: "string" },
          sectorId: { type: "string" }
        }
      },
      SetAssetActiveRequest: {
        type: "object",
        additionalProperties: false,
        required: ["isActive"],
        properties: { isActive: { type: "boolean" } }
      },
      Asset: {
        type: "object",
        required: [
          "id",
          "ticker",
          "name",
          "externalCode",
          "isActive",
          "createdAt",
          "updatedAt",
          "assetType",
          "currency",
          "sector"
        ],
        properties: {
          id: { type: "string" },
          ticker: { type: "string" },
          name: { type: "string" },
          externalCode: { type: ["string", "null"] },
          isActive: { type: "boolean" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
          assetType: { $ref: "#/components/schemas/AssetType" },
          currency: { $ref: "#/components/schemas/Currency" },
          sector: { anyOf: [{ $ref: "#/components/schemas/Sector" }, { type: "null" }] }
        }
      },
      AssetList: {
        type: "object",
        required: ["items", "nextCursor"],
        properties: {
          items: { type: "array", items: { $ref: "#/components/schemas/Asset" } },
          nextCursor: { type: ["string", "null"] }
        }
      },
      AssetResponse: {
        type: "object",
        required: ["item"],
        properties: { item: { $ref: "#/components/schemas/Asset" } }
      },
      PortfolioPositionInput: {
        type: "object",
        additionalProperties: false,
        required: ["assetId", "quantity", "weight", "purchasePrice"],
        properties: {
          assetId: { type: "string", minLength: 1, maxLength: 191 },
          quantity: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          weight: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,2})(?:\\.[0-9]{1,4})?$" },
          purchasePrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          acquiredAt: { type: "string", format: "date-time" }
        }
      },
      PortfolioWriteRequest: {
        type: "object",
        additionalProperties: false,
        required: ["name", "baseCurrencyId", "positions"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 191 },
          baseCurrencyId: { type: "string", minLength: 1, maxLength: 191 },
          positions: {
            type: "array",
            minItems: 1,
            maxItems: 100,
            items: { $ref: "#/components/schemas/PortfolioPositionInput" }
          }
        },
        description: "Weights must be positive and sum exactly to 100%. Quantity and purchase price must be positive decimal strings."
      },
      PortfolioPosition: {
        type: "object",
        required: ["id", "asset", "quantity", "weight", "purchasePrice", "acquiredAt"],
        properties: {
          id: { type: "string" },
          asset: {
            type: "object",
            required: ["id", "ticker", "name", "isActive", "currency"],
            properties: {
              id: { type: "string" },
              ticker: { type: "string" },
              name: { type: "string" },
              isActive: { type: "boolean" },
              currency: {
                type: "object",
                required: ["code"],
                properties: { code: { type: "string" } }
              }
            }
          },
          quantity: { type: "string" },
          weight: { type: "string" },
          purchasePrice: { type: "string" },
          acquiredAt: { type: ["string", "null"], format: "date-time" }
        }
      },
      Portfolio: {
        type: "object",
        required: ["id", "name", "baseCurrency", "investedAmount", "positions", "createdAt", "updatedAt"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          baseCurrency: { $ref: "#/components/schemas/Currency" },
          investedAmount: { type: "string", description: "Net nominal held inside the portfolio in base currency" },
          positions: {
            type: "array",
            items: { $ref: "#/components/schemas/PortfolioPosition" }
          },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" }
        }
      },
      PortfolioResponse: {
        type: "object",
        required: ["item"],
        properties: { item: { $ref: "#/components/schemas/Portfolio" } }
      },
      PortfolioList: {
        type: "object",
        required: ["items"],
        properties: {
          items: { type: "array", items: { $ref: "#/components/schemas/Portfolio" } }
        }
      },
      PortfolioAnalysisRequest: {
        type: "object",
        additionalProperties: false,
        required: ["from", "through"],
        properties: {
          from: { type: "string", format: "date" },
          through: { type: "string", format: "date" },
          riskFreeRateMode: {
            type: "string",
            enum: ["manual", "benchmark"],
            default: "manual",
            description: "Omit for backward compatibility to use the manual mode. Benchmark mode must be requested explicitly."
          },
          annualRiskFreeRate: {
            type: "string",
            pattern: "^-?(?:0|[1-9][0-9]{0,2})(?:\\.[0-9]{1,6})?$",
            description: "Required only for manual mode. Caller-supplied annual scenario rate as a decimal fraction (0.03 means 3%); must be greater than -1 and at most 1. Omit for benchmark mode."
          }
        }
      },
      PortfolioAnalysis: {
        type: "object",
        required: [
          "analysisId",
          "createdAt",
          "portfolioId",
          "methodology",
          "positionWeights",
          "quoteSources",
          "from",
          "through",
          "riskFreeRateMode",
          "annualRiskFreeRate",
          "benchmarkRate",
          "commonQuoteDateCount",
          "dailyReturnObservationCount",
          "periodReturn",
          "annualizedReturn",
          "annualizedVolatility",
          "sharpeRatio",
          "valueAtRisk95",
          "concentrationIndex",
          "diversificationIndex",
          "interpretation"
        ],
        properties: {
          analysisId: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
          portfolioId: { type: "string" },
          methodology: {
            type: "string",
            enum: ["fixed_weight_rebalanced_scenario"],
            description: "A model that rebalances to stored portfolio weights on each synchronized quote date; not the investor's realized historical performance."
          },
          positionWeights: {
            type: "array",
            description: "Portfolio asset weights captured when the scenario was calculated.",
            items: {
              type: "object",
              required: ["assetId", "ticker", "weight"],
              properties: {
                assetId: { type: "string" },
                ticker: { type: "string" },
                weight: {
                  type: "string",
                  description: "Percentage weight as a decimal string."
                }
              }
            }
          },
          quoteSources: {
            type: "array",
            description: "Enabled market-data sources actually selected for the quotes used in this analysis.",
            items: {
              type: "object",
              required: ["code", "name"],
              properties: {
                code: { type: "string" },
                name: { type: "string" }
              }
            }
          },
          from: { type: "string", format: "date" },
          through: { type: "string", format: "date" },
          riskFreeRateMode: { type: "string", enum: ["manual", "benchmark"] },
          annualRiskFreeRate: {
            oneOf: [{ type: "string" }, { type: "null" }],
            description: "Caller-supplied annual rate in manual mode; null when benchmark mode is used."
          },
          benchmarkRate: {
            oneOf: [
              { $ref: "#/components/schemas/BenchmarkRateAssumption" },
              { type: "null" }
            ]
          },
          commonQuoteDateCount: { type: "integer", minimum: 253, description: "Synchronized daily close dates used; each asset must have a quote on every included date." },
          dailyReturnObservationCount: { type: "integer", minimum: 252 },
          periodReturn: { type: "number", description: "Compounded return for the selected period, as a fraction." },
          annualizedReturn: { type: "number", description: "Geometric annualized scenario return using 252 quote intervals per year, as a fraction." },
          annualizedVolatility: { type: "number", minimum: 0, description: "Sample standard deviation annualized with sqrt(252), as a fraction." },
          sharpeRatio: { type: ["number", "null"], description: "Annualized differential-return Sharpe ratio using the selected manual or currency-specific benchmark rate; null when volatility is zero. Volatility and Sharpe annualize using sqrt(252), assuming uncorrelated observations." },
          valueAtRisk95: { type: "number", minimum: 0, description: "Nearest-rank historical 95% one-quote-interval VaR from at least 252 return observations, as a non-negative loss fraction; it does not bound worst-case loss." },
          concentrationIndex: { type: "number", minimum: 0, maximum: 1, description: "Herfindahl-Hirschman concentration index from stored position weights, scaled from 0 to 1." },
          diversificationIndex: { type: "number", minimum: 0, maximum: 1, description: "One minus the HHI concentration index; a simple complement, not a separate regulatory standard." },
          interpretation: {
            oneOf: [
              { $ref: "#/components/schemas/PortfolioAnalysisInterpretation" },
              { type: "null" }
            ],
            description: "Russian-language description of the saved analysis: deterministic factual text by default, or an AI-generated explanation when the configured AI provider succeeds (falls back to deterministic on failure). Older saved analyses may not have an interpretation."
          }
        }
      },
      PortfolioAnalysisInterpretation: {
        type: "object",
        additionalProperties: false,
        required: ["locale", "source", "summary", "risks", "recommendations"],
        properties: {
          locale: { type: "string", enum: ["ru"] },
          source: { type: "string", enum: ["deterministic", "external"], description: "deterministic = built-in factual text; external = generated by the configured AI provider." },
          summary: { type: "string" },
          risks: { type: "array", items: { type: "string" } },
          recommendations: {
            type: "array",
            items: { type: "string" },
            description: "General risk-management suggestions for external interpretations, always ending with a non-advisory disclaimer; empty for the deterministic factual interpretation."
          }
        }
      },
      PortfolioAnalysisResponse: {
        type: "object",
        required: ["item"],
        properties: { item: { $ref: "#/components/schemas/PortfolioAnalysis" } }
      },
      PortfolioAnalysisList: {
        type: "object",
        required: ["items", "nextCursor"],
        properties: {
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/PortfolioAnalysis" }
          },
          nextCursor: { type: ["string", "null"] }
        }
      },
      HistoricalQuoteInput: {
        type: "object",
        additionalProperties: false,
        required: [
          "tradeDate",
          "openPrice",
          "closePrice",
          "highPrice",
          "lowPrice",
          "volume"
        ],
        properties: {
          tradeDate: { type: "string", format: "date" },
          openPrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          closePrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          highPrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          lowPrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          volume: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,27})(?:\\.[0-9]{1,8})?$" }
        },
        description: "Prices must be positive, highPrice must cover open/close/low, and volume must be non-negative."
      },
      HistoricalQuoteImportRequest: {
        type: "object",
        additionalProperties: false,
        required: ["quotes"],
        properties: {
          quotes: {
            type: "array",
            minItems: 1,
            maxItems: 500,
            items: { $ref: "#/components/schemas/HistoricalQuoteInput" }
          }
        }
      },
      HistoricalQuote: {
        type: "object",
        required: [
          "id",
          "assetId",
          "source",
          "tradeDate",
          "openPrice",
          "closePrice",
          "highPrice",
          "lowPrice",
          "volume",
          "createdAt"
        ],
        properties: {
          id: { type: "string" },
          assetId: { type: "string" },
          source: { $ref: "#/components/schemas/MarketDataSource" },
          tradeDate: { type: "string", format: "date" },
          openPrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          closePrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          highPrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          lowPrice: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,8})?$" },
          volume: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,27})(?:\\.[0-9]{1,8})?$" },
          createdAt: { type: "string", format: "date-time" }
        }
      },
      BenchmarkRateFixingProvenance: {
        type: "object",
        additionalProperties: false,
        required: ["effectiveDate", "annualRatePercent", "sourceUrl", "fetchedAt"],
        properties: {
          effectiveDate: { type: "string", format: "date" },
          annualRatePercent: { type: "string" },
          sourceUrl: { type: "string", format: "uri" },
          fetchedAt: { type: "string", format: "date-time" }
        }
      },
      BenchmarkRateAssumption: {
        type: "object",
        additionalProperties: false,
        required: ["currencyCode", "sourceCode", "dayCountBasis", "fixings"],
        properties: {
          currencyCode: { type: "string", enum: ["RUB", "USD", "EUR"] },
          sourceCode: { type: "string", enum: ["RUONIA", "SOFR", "ESTR"] },
          dayCountBasis: {
            oneOf: [
              { type: "string", enum: ["ACT/360", "ACT/ACT (365/366)"] },
              {
                type: "integer",
                enum: [360, 365],
                description: "Legacy value in previously saved analysis snapshots."
              }
            ]
          },
          fixings: {
            type: "array",
            items: { $ref: "#/components/schemas/BenchmarkRateFixingProvenance" }
          }
        }
      },
      BenchmarkRateRangeRequest: {
        type: "object",
        additionalProperties: false,
        required: ["from", "through"],
        properties: {
          from: { type: "string", format: "date" },
          through: { type: "string", format: "date" }
        },
        description: "Inclusive date range, at most 1,830 days and not in the future."
      },
      BenchmarkRateObservation: {
        type: "object",
        required: [
          "id",
          "currencyCode",
          "sourceCode",
          "effectiveDate",
          "annualRatePercent",
          "sourceUrl",
          "fetchedAt"
        ],
        properties: {
          id: { type: "string" },
          currencyCode: { type: "string", enum: ["RUB", "USD", "EUR"] },
          sourceCode: { type: "string", enum: ["RUONIA", "SOFR", "ESTR"] },
          effectiveDate: { type: "string", format: "date" },
          annualRatePercent: { type: "string", description: "Annualized percentage as published by the source, e.g. 3.91 means 3.91%." },
          sourceUrl: { type: "string", format: "uri" },
          fetchedAt: { type: "string", format: "date-time" }
        }
      },
      BenchmarkRateList: {
        type: "object",
        required: ["items"],
        properties: {
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/BenchmarkRateObservation" }
          }
        }
      },
      BenchmarkRateSyncResult: {
        type: "object",
        required: ["currencyCode", "sourceCode", "from", "through", "items"],
        properties: {
          currencyCode: { type: "string", enum: ["RUB", "USD", "EUR"] },
          sourceCode: { type: "string", enum: ["RUONIA", "SOFR", "ESTR"] },
          from: { type: "string", format: "date" },
          through: { type: "string", format: "date" },
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/BenchmarkRateObservation" }
          }
        }
      },
      MarketDataSource: {
        type: "object",
        required: ["id", "code", "name", "type"],
        properties: {
          id: { type: "string" },
          code: { type: "string" },
          name: { type: "string" },
          type: { type: "string", enum: ["ADMIN_IMPORT", "PROVIDER"] }
        }
      },
      CreateMarketDataProviderRequest: {
        type: "object",
        additionalProperties: false,
        required: ["code", "name", "endpointTemplate"],
        properties: {
          code: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_]{1,63}$" },
          name: { type: "string", minLength: 1, maxLength: 191 },
          endpointTemplate: {
            type: "string",
            maxLength: 2048,
            description: "HTTPS URL template containing {ticker}; may also contain {from} and {through} (YYYY-MM-DD) for historical imports; never include credentials."
          },
          authType: {
            type: "string",
            enum: ["NONE", "BEARER_TOKEN_ENV", "API_KEY_HEADER_ENV", "API_KEY_QUERY_ENV"],
            default: "NONE"
          },
          credentialEnvKey: {
            type: "string",
            pattern: "^[A-Z_][A-Z0-9_]{0,190}$",
            description: "Environment variable name; the secret value is never sent or stored here."
          },
          credentialHeaderName: { type: "string", pattern: "^[A-Za-z0-9-]{1,64}$" },
          priority: { type: "integer", minimum: 1, maximum: 10000, default: 100 },
          pollIntervalSeconds: {
            type: "integer",
            minimum: 10,
            maximum: 86400,
            default: 60
          }
        }
      },
      JsonPathSegment: {
        oneOf: [
          { type: "string", minLength: 1, maxLength: 128 },
          { type: "integer", minimum: 0, maximum: 100000 }
        ]
      },
      RealtimeQuoteMappingProfile: {
        type: "object",
        additionalProperties: false,
        required: ["version", "recordPath", "observedAtPath", "lastPricePath"],
        properties: {
          version: { type: "integer", enum: [1] },
          recordPath: {
            type: "array",
            maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          observedAtPath: {
            type: "array",
            minItems: 1,
            maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          lastPricePath: {
            type: "array",
            minItems: 1,
            maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          bidPricePath: {
            type: "array",
            minItems: 1,
            maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          askPricePath: {
            type: "array",
            minItems: 1,
            maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          historicalQuoteMapping: { $ref: "#/components/schemas/HistoricalQuoteMappingProfile" }
        }
      },
      HistoricalQuoteMappingProfile: {
        type: "object",
        additionalProperties: false,
        required: [
          "tradeDatePath",
          "openPricePath",
          "closePricePath",
          "highPricePath",
          "lowPricePath",
          "volumePath"
        ],
        properties: {
          tradeDatePath: {
            type: "array", minItems: 1, maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          openPricePath: {
            type: "array", minItems: 1, maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          closePricePath: {
            type: "array", minItems: 1, maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          highPricePath: {
            type: "array", minItems: 1, maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          lowPricePath: {
            type: "array", minItems: 1, maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          volumePath: {
            type: "array", minItems: 1, maxItems: 16,
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          }
        }
      },
      UpdateMarketDataProviderRequest: {
        type: "object",
        additionalProperties: false,
        minProperties: 1,
        properties: {
          name: { type: "string", minLength: 1, maxLength: 191 },
          endpointTemplate: { type: "string", minLength: 1, maxLength: 2048 },
          authType: {
            type: "string",
            enum: ["NONE", "BEARER_TOKEN_ENV", "API_KEY_HEADER_ENV", "API_KEY_QUERY_ENV"]
          },
          credentialEnvKey: {
            anyOf: [
              { type: "string", pattern: "^[A-Z_][A-Z0-9_]{0,190}$" },
              { type: "null" }
            ]
          },
          credentialHeaderName: {
            anyOf: [
              { type: "string", pattern: "^[A-Za-z0-9-]{1,64}$" },
              { type: "null" }
            ]
          },
          priority: { type: "integer", minimum: 1, maximum: 10000 },
          pollIntervalSeconds: { type: "integer", minimum: 10, maximum: 86400 },
          mappingProfile: {
            anyOf: [
              { $ref: "#/components/schemas/RealtimeQuoteMappingProfile" },
              { type: "null" }
            ]
          },
          isEnabled: { type: "boolean" }
        }
      },
      MarketDataMappingSampleRequest: {
        type: "object",
        additionalProperties: false,
        required: ["sample"],
        properties: { sample: {} }
      },
      MarketDataMappingCandidate: {
        type: "object",
        required: ["recordPath", "fields", "ambiguousFields", "missingRequiredFields"],
        properties: {
          recordPath: {
            type: "array",
            items: { $ref: "#/components/schemas/JsonPathSegment" }
          },
          fields: {
            type: "object",
            properties: {
              observedAt: { type: "array", items: { $ref: "#/components/schemas/JsonPathSegment" } },
              lastPrice: { type: "array", items: { $ref: "#/components/schemas/JsonPathSegment" } },
              bidPrice: { type: "array", items: { $ref: "#/components/schemas/JsonPathSegment" } },
              askPrice: { type: "array", items: { $ref: "#/components/schemas/JsonPathSegment" } }
            }
          },
          ambiguousFields: {
            type: "object",
            additionalProperties: {
              type: "array",
              items: {
                type: "array",
                items: { $ref: "#/components/schemas/JsonPathSegment" }
              }
            }
          },
          missingRequiredFields: {
            type: "array",
            items: { type: "string", enum: ["observedAt", "lastPrice"] }
          }
        }
      },
      MarketDataMappingSuggestionResponse: {
        type: "object",
        required: ["suggestion"],
        properties: {
          suggestion: {
            type: "object",
            required: ["engine", "administratorApprovalRequired", "candidates"],
            properties: {
              engine: { type: "string", enum: ["deterministic", "ollama"] },
              administratorApprovalRequired: { type: "boolean", const: true },
              candidates: {
                type: "array",
                items: { $ref: "#/components/schemas/MarketDataMappingCandidate" }
              }
            }
          }
        }
      },
      MarketDataProvider: {
        type: "object",
        required: [
          "id",
          "code",
          "name",
          "endpointTemplate",
          "authType",
          "credentialEnvKey",
          "credentialHeaderName",
          "priority",
          "pollIntervalSeconds",
          "mappingProfile",
          "isEnabled",
          "nextPollAt",
          "pollLeaseUntil",
          "lastPolledAt",
          "lastSucceededAt",
          "lastErrorCode",
          "consecutiveFailures",
          "createdAt",
          "updatedAt"
        ],
        properties: {
          id: { type: "string" },
          code: { type: "string" },
          name: { type: "string" },
          endpointTemplate: { type: "string" },
          authType: {
            type: "string",
            enum: ["NONE", "BEARER_TOKEN_ENV", "API_KEY_HEADER_ENV", "API_KEY_QUERY_ENV"]
          },
          credentialEnvKey: { type: ["string", "null"] },
          credentialHeaderName: { type: ["string", "null"] },
          priority: { type: "integer" },
          pollIntervalSeconds: { type: "integer" },
          mappingProfile: {
            anyOf: [
              { $ref: "#/components/schemas/RealtimeQuoteMappingProfile" },
              { type: "null" }
            ]
          },
          isEnabled: { type: "boolean" },
          nextPollAt: { type: ["string", "null"], format: "date-time" },
          pollLeaseUntil: { type: ["string", "null"], format: "date-time" },
          lastPolledAt: { type: ["string", "null"], format: "date-time" },
          lastSucceededAt: { type: ["string", "null"], format: "date-time" },
          lastErrorCode: {
            type: ["string", "null"],
            enum: [
              "ASSET_LIMIT_EXCEEDED",
              "CONFIGURATION_ERROR",
              "HTTP_ERROR",
              "INVALID_RESPONSE",
              "NETWORK_ERROR",
              "PERSISTENCE_ERROR",
              null
            ]
          },
          consecutiveFailures: { type: "integer", minimum: 0 },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" }
        }
      },
      MarketDataProviderResponse: {
        type: "object",
        required: ["item"],
        properties: { item: { $ref: "#/components/schemas/MarketDataProvider" } }
      },
      MarketDataProviderList: {
        type: "object",
        required: ["items"],
        properties: {
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/MarketDataProvider" }
          }
        }
      },
      HistoricalQuoteProviderImportRequest: {
        type: "object",
        additionalProperties: false,
        required: ["assetId", "from", "through"],
        properties: {
          assetId: { type: "string", minLength: 1, maxLength: 191 },
          from: { type: "string", format: "date" },
          through: { type: "string", format: "date" }
        }
      },
      HistoricalQuoteProviderImportResponse: {
        type: "object",
        required: ["item"],
        properties: {
          item: {
            type: "object",
            required: ["assetId", "sourceId", "from", "through", "importedCount"],
            properties: {
              assetId: { type: "string" },
              sourceId: { type: "string" },
              from: { type: "string", format: "date" },
              through: { type: "string", format: "date" },
              importedCount: { type: "integer", minimum: 0 }
            }
          }
        }
      },
      QuoteCoverageResponse: {
        type: "object",
        required: ["item"],
        properties: {
          item: {
            type: "object",
            required: [
              "assetId", "from", "through", "shared", "private",
              "effectiveDateCount", "analysisReady"
            ],
            properties: {
              assetId: { type: "string" },
              from: { type: "string", format: "date" },
              through: { type: "string", format: "date" },
              shared: {
                type: "object",
                required: ["coveredDates", "bySource", "firstDate", "lastDate"],
                properties: {
                  coveredDates: { type: "array", items: { type: "string", format: "date" } },
                  bySource: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["sourceId", "code", "type", "quoteCount"],
                      properties: {
                        sourceId: { type: "string" },
                        code: { type: "string" },
                        type: { type: "string", enum: ["ADMIN_IMPORT", "PROVIDER", "USER_UPLOAD"] },
                        quoteCount: { type: "integer", minimum: 0 }
                      }
                    }
                  },
                  firstDate: { type: ["string", "null"], format: "date" },
                  lastDate: { type: ["string", "null"], format: "date" }
                }
              },
              private: {
                type: "object",
                required: ["coveredDates", "quoteCount"],
                properties: {
                  coveredDates: { type: "array", items: { type: "string", format: "date" } },
                  quoteCount: { type: "integer", minimum: 0 }
                }
              },
              effectiveDateCount: { type: "integer", minimum: 0 },
              analysisReady: { type: "boolean" }
            }
          }
        }
      },
      ProviderQuoteFetchRequest: {
        type: "object",
        additionalProperties: false,
        properties: {
          period: { type: "string", enum: ["1Y", "3Y", "5Y", "MAX"] },
          from: { type: "string", format: "date" },
          through: { type: "string", format: "date" }
        }
      },
      ProviderQuoteFetchResponse: {
        type: "object",
        required: ["item"],
        properties: {
          item: {
            type: "object",
            required: ["assetId", "from", "through", "sources", "totalImported"],
            properties: {
              assetId: { type: "string" },
              from: { type: "string", format: "date" },
              through: { type: "string", format: "date" },
              totalImported: { type: "integer", minimum: 0 },
              sources: {
                type: "array",
                items: {
                  type: "object",
                  required: ["sourceId", "code", "status", "importedCount", "errorCode"],
                  properties: {
                    sourceId: { type: "string" },
                    code: { type: "string" },
                    status: { type: "string", enum: ["imported", "empty", "error"] },
                    importedCount: { type: "integer", minimum: 0 },
                    errorCode: { type: ["string", "null"] }
                  }
                }
              }
            }
          }
        }
      },
      HistoricalQuoteList: {
        type: "object",
        required: ["items"],
        properties: {
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/HistoricalQuote" }
          }
      },
      PrivateQuoteCsvRequest: {
          type: "string",
          minLength: 1,
          maxLength: 1000000,
          description: "UTF-8 CSV with the exact columns tradeDate, openPrice, closePrice, highPrice, lowPrice, volume."
      },
      PrivateQuoteCsvIssue: {
          type: "object",
          additionalProperties: false,
          required: ["row", "message"],
          properties: {
            row: { type: "integer", minimum: 1 },
            message: { type: "string" }
          }
      },
      PrivateQuoteCsvPreview: {
          type: "object",
          additionalProperties: false,
          required: ["valid", "rowCount", "sample", "errors"],
          properties: {
            valid: { type: "boolean" },
            rowCount: { type: "integer", minimum: 0 },
            sample: {
              type: "array",
              maxItems: 10,
              items: { $ref: "#/components/schemas/HistoricalQuoteInput" }
            },
            errors: {
              type: "array",
              items: { $ref: "#/components/schemas/PrivateQuoteCsvIssue" }
            }
          }
      },
      PrivateHistoricalQuote: {
          type: "object",
          additionalProperties: false,
          required: [
            "id",
            "assetId",
            "source",
            "tradeDate",
            "openPrice",
            "closePrice",
            "highPrice",
            "lowPrice",
            "volume",
            "createdAt"
          ],
          properties: {
            id: { type: "string" },
            assetId: { type: "string" },
            source: {
              type: "object",
              required: ["id", "code", "name", "type"],
              properties: {
                id: { type: "string", enum: ["USER_UPLOAD"] },
                code: { type: "string", enum: ["USER_UPLOAD"] },
                name: { type: "string" },
                type: { type: "string", enum: ["USER_UPLOAD"] }
              }
            },
            tradeDate: { type: "string", format: "date" },
            openPrice: { type: "string" },
            closePrice: { type: "string" },
            highPrice: { type: "string" },
            lowPrice: { type: "string" },
            volume: { type: "string" },
            createdAt: { type: "string", format: "date-time" }
          }
      },
      PrivateHistoricalQuoteList: {
          type: "object",
          required: ["items"],
          properties: {
            items: {
              type: "array",
              items: { $ref: "#/components/schemas/PrivateHistoricalQuote" }
            }
          }
        },
      AuditEvent: {
        type: "object",
        required: [
          "id",
          "userId",
          "action",
          "entityType",
          "entityId",
          "details",
          "ipAddress",
          "userAgent",
          "createdAt"
        ],
        properties: {
          id: { type: "string" },
          userId: { type: ["string", "null"] },
          action: { type: "string" },
          entityType: { type: "string" },
          entityId: { type: ["string", "null"] },
          details: { type: ["object", "null"], additionalProperties: true },
          ipAddress: { type: ["string", "null"] },
          userAgent: { type: ["string", "null"] },
          createdAt: { type: "string", format: "date-time" }
        }
      },
      AuditEventPage: {
        type: "object",
        required: ["items", "nextCursor"],
        properties: {
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/AuditEvent" }
          },
          nextCursor: { type: ["string", "null"] }
        }
      },
      UserActivityInsightsNarrative: {
        type: "object",
        required: ["summary", "observations", "recommendations", "source"],
        properties: {
          summary: { type: "string" },
          observations: { type: "array", items: { type: "string" } },
          recommendations: {
            type: "array",
            items: { type: "string" },
            description: "Always ends with a non-advisory disclaimer."
          },
          source: {
            type: "string",
            enum: ["deterministic", "external"],
            description: "deterministic = built-in factual text; external = generated by the configured AI provider."
          }
        }
      },
      UserActivityInsights: {
        type: "object",
        required: [
          "generatedAt",
          "window",
          "portfolios",
          "analyses",
          "activity",
          "narrative"
        ],
        properties: {
          generatedAt: { type: "string", format: "date-time" },
          window: {
            type: "object",
            required: ["eventsAnalysed", "truncated"],
            properties: {
              eventsAnalysed: { type: "integer", minimum: 0 },
              truncated: {
                type: "boolean",
                description: "True when more than 1000 activity events exist and only the newest were analysed."
              }
            }
          },
          portfolios: {
            type: "object",
            required: ["total", "positionsTotal", "withAnalyses"],
            properties: {
              total: { type: "integer", minimum: 0 },
              positionsTotal: { type: "integer", minimum: 0 },
              withAnalyses: { type: "integer", minimum: 0 }
            }
          },
          analyses: {
            type: "object",
            required: [
              "total",
              "latestAt",
              "averagePeriodReturn",
              "averageAnnualizedReturn",
              "averageAnnualizedVolatility",
              "averageSharpeRatio",
              "averageValueAtRisk95",
              "averageDiversificationIndex"
            ],
            properties: {
              total: { type: "integer", minimum: 0 },
              latestAt: { type: ["string", "null"], format: "date-time" },
              averagePeriodReturn: { type: ["number", "null"] },
              averageAnnualizedReturn: { type: ["number", "null"] },
              averageAnnualizedVolatility: { type: ["number", "null"] },
              averageSharpeRatio: { type: ["number", "null"] },
              averageValueAtRisk95: { type: ["number", "null"] },
              averageDiversificationIndex: { type: ["number", "null"] }
            }
          },
          activity: {
            type: "object",
            required: ["eventsTotal", "byAction", "firstEventAt", "lastEventAt"],
            properties: {
              eventsTotal: { type: "integer", minimum: 0 },
              byAction: {
                type: "object",
                additionalProperties: { type: "integer", minimum: 0 }
              },
              firstEventAt: { type: ["string", "null"], format: "date-time" },
              lastEventAt: { type: ["string", "null"], format: "date-time" }
            }
          },
          narrative: { $ref: "#/components/schemas/UserActivityInsightsNarrative" }
        }
      },
      AdminUser: {
        type: "object",
        required: ["id", "email", "displayName", "role", "isActive"],
        properties: {
          id: { type: "string" },
          email: { type: "string", format: "email" },
          displayName: { type: "string" },
          role: { type: "string", enum: ["INVESTOR", "ADMIN"] },
          isActive: { type: "boolean" }
        }
      },
      AdminUserResponse: {
        type: "object",
        required: ["item"],
        properties: { item: { $ref: "#/components/schemas/AdminUser" } }
      },
      AdminUserPage: {
        type: "object",
        required: ["items", "nextCursor"],
        properties: {
          items: {
            type: "array",
            items: { $ref: "#/components/schemas/AdminUser" }
          },
          nextCursor: { type: ["string", "null"] }
        }
      },
      CreateUserRequest: {
        type: "object",
        additionalProperties: false,
        required: ["email", "password", "displayName", "role"],
        properties: {
          email: { type: "string", format: "email", maxLength: 254 },
          password: { type: "string", minLength: 12, maxLength: 128 },
          displayName: { type: "string", minLength: 1, maxLength: 100 },
          role: { type: "string", enum: ["INVESTOR", "ADMIN"] }
        }
      },
      UpdateUserRequest: {
        type: "object",
        additionalProperties: false,
        properties: {
          displayName: { type: "string", minLength: 1, maxLength: 100 },
          role: { type: "string", enum: ["INVESTOR", "ADMIN"] },
          isActive: { type: "boolean" }
        }
      },
      ApiError: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: {
                type: "string",
                description: "Stable machine-readable error code, e.g. PORTFOLIO_NOT_FOUND or INSUFFICIENT_PERMISSIONS."
              },
              message: { type: "string" },
              details: {
                description: "Optional structured details, e.g. per-row CSV validation issues."
              }
            }
          },
          requestId: {
            type: "string",
            description: "Correlation ID of the failed request; also sent as the X-Request-Id response header."
          }
        }
      }
      }
    }
  }
};

export default openApiDocument;
