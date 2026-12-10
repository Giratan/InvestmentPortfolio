$ErrorActionPreference = "Stop"

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$envPath = Join-Path $projectRoot ".env"
$exampleEnvPath = Join-Path $projectRoot ".env.example"
$model = "qwen3:4b"
$baseUrl = "http://127.0.0.1:11434"

function Resolve-OllamaExecutable {
  $command = Get-Command "ollama.exe" -ErrorAction SilentlyContinue
  if ($command) {
    return $command.Source
  }

  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"),
    (Join-Path $env:ProgramFiles "Ollama\ollama.exe"),
    (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\ollama.exe")
  )
  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
      return $candidate
    }
  }
  return $null
}

function Test-OllamaApi {
  try {
    $null = Invoke-RestMethod -Uri "$baseUrl/api/tags" -TimeoutSec 3
    return $true
  } catch {
    return $false
  }
}

if (-not (Resolve-OllamaExecutable)) {
  $winget = Get-Command "winget.exe" -ErrorAction SilentlyContinue
  if (-not $winget) {
    throw "Ollama is missing and winget is unavailable. Install Ollama from https://ollama.com/download, then rerun this script."
  }

  Write-Host "Installing Ollama using the official winget package..."
  & $winget.Source install `
    --id Ollama.Ollama `
    --exact `
    --source winget `
    --silent `
    --accept-source-agreements `
    --accept-package-agreements
  if ($LASTEXITCODE -ne 0 -and -not (Resolve-OllamaExecutable)) {
    throw "Ollama installation failed with exit code $LASTEXITCODE."
  }
}

$ollama = Resolve-OllamaExecutable
if (-not $ollama) {
  throw "Ollama installation completed, but ollama.exe could not be located."
}

if (-not (Test-OllamaApi)) {
  Write-Host "Starting the local Ollama service..."
  $previousOllamaHost = $env:OLLAMA_HOST
  $env:OLLAMA_HOST = "127.0.0.1:11434"
  try {
    $serveProcess = Start-Process -FilePath $ollama -ArgumentList "serve" -WindowStyle Hidden -PassThru
  } finally {
    $env:OLLAMA_HOST = $previousOllamaHost
  }
  $deadline = [DateTime]::UtcNow.AddSeconds(60)
  while ([DateTime]::UtcNow -lt $deadline) {
    if (Test-OllamaApi) {
      break
    }
    if ($serveProcess.HasExited) {
      throw "The Ollama service exited before its local API became available."
    }
    Start-Sleep -Seconds 2
  }
  if (-not (Test-OllamaApi)) {
    throw "The local Ollama API did not become available at $baseUrl."
  }
}

$installedModels = & $ollama list
if ($LASTEXITCODE -ne 0) {
  throw "Could not query the installed Ollama models."
}
$modelIsInstalled = @($installedModels | Where-Object { $_ -match "^\s*qwen3:4b\s" }).Count -gt 0
if (-not $modelIsInstalled) {
  Write-Host "Downloading $model. This can take several minutes..."
  & $ollama pull $model
  if ($LASTEXITCODE -ne 0) {
    throw "Ollama failed to download $model."
  }
}

$modelList = Invoke-RestMethod -Uri "$baseUrl/api/tags" -TimeoutSec 5
$availableModel = @($modelList.models | Where-Object {
  $_.name -eq $model -or $_.model -eq $model
}).Count -gt 0
if (-not $availableModel) {
  throw "Ollama does not report the expected model $model after setup."
}

$createdEnvFromExample = $false
if (-not (Test-Path -LiteralPath $envPath -PathType Leaf)) {
  if (-not (Test-Path -LiteralPath $exampleEnvPath -PathType Leaf)) {
    throw "Neither .env nor .env.example exists in the project root."
  }
  Copy-Item -LiteralPath $exampleEnvPath -Destination $envPath
  $createdEnvFromExample = $true
}

$lines = [System.Collections.Generic.List[string]]::new()
foreach ($line in [System.IO.File]::ReadAllLines($envPath)) {
  $lines.Add($line)
}
$settings = [ordered]@{
  MARKET_DATA_MAPPING_ASSISTANT = "ollama"
  OLLAMA_BASE_URL = $baseUrl
  OLLAMA_MODEL = $model
}

foreach ($key in $settings.Keys) {
  $pattern = "^\s*" + [regex]::Escape($key) + "\s*="
  $matchingIndexes = @()
  for ($index = 0; $index -lt $lines.Count; $index++) {
    if ($lines[$index] -match $pattern) {
      $matchingIndexes += $index
    }
  }
  if ($matchingIndexes.Count -gt 1) {
    throw "The .env file contains duplicate settings for $key; remove duplicates and rerun."
  }
  if ($matchingIndexes.Count -eq 1) {
    $lines[$matchingIndexes[0]] = "$key=$($settings[$key])"
  } else {
    $lines.Add("$key=$($settings[$key])")
  }
}

$environmentFileId = [guid]::NewGuid().ToString("N")
$temporaryEnvPath = Join-Path $projectRoot (".env." + $environmentFileId + ".tmp")
$backupEnvPath = Join-Path $projectRoot (".env." + $environmentFileId + ".backup.tmp")
try {
  $encoding = [System.Text.UTF8Encoding]::new($false)
  [System.IO.File]::WriteAllLines($temporaryEnvPath, $lines.ToArray(), $encoding)
  if (Test-Path -LiteralPath $envPath -PathType Leaf) {
    [System.IO.File]::Replace($temporaryEnvPath, $envPath, $backupEnvPath)
  } else {
    [System.IO.File]::Move($temporaryEnvPath, $envPath)
  }
} finally {
  foreach ($temporaryPath in @($temporaryEnvPath, $backupEnvPath)) {
    if (Test-Path -LiteralPath $temporaryPath -PathType Leaf) {
      Remove-Item -LiteralPath $temporaryPath
    }
  }
}

Write-Host "Ollama and $model are ready."
Write-Host "Local mapping assistant configured. Restart the API to apply .env changes."
if ($createdEnvFromExample) {
  Write-Warning "A new .env was copied from the template. Configure DATABASE_URL and SESSION_SECRET before starting the API."
}
