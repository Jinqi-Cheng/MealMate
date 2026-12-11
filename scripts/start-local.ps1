param(
    [switch] $WeChat,
    [switch] $LiveAI
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$python = Join-Path $projectRoot '.venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $python -PathType Leaf)) {
    throw 'Create the project virtual environment first. See README.md.'
}

$localValues = @{}
if ($WeChat -or $LiveAI) {
    foreach ($line in (Get-Content -LiteralPath (Join-Path $projectRoot '.env.local') -Encoding utf8)) {
        if ($line -match '^\s*(WECHAT_APP_ID|WECHAT_APP_SECRET|API_KEY)\s*=\s*(.*?)\s*$') {
            $name = $Matches[1]
            if ($localValues.ContainsKey($name)) { throw "Duplicate setting in .env.local: $name" }
            $localValues[$name] = $Matches[2].Trim().Trim('"').Trim("'")
        }
    }
}

$env:MEALMATE_MODE = 'development'
$env:DB_ENGINE = 'sqlite'
$env:DEV_LOGIN = if ($WeChat) { '0' } else { '1' }
$env:AI_MOCK = if ($LiveAI) { '0' } else { '1' }
if ($WeChat) {
    $project = Get-Content -LiteralPath (Join-Path $projectRoot 'miniprogram/project.config.json') -Raw -Encoding utf8 | ConvertFrom-Json
    if ($localValues.WECHAT_APP_ID -cnotmatch '^wx[0-9a-fA-F]{16}$' -or $localValues.WECHAT_APP_ID -cne $project.appid) {
        throw 'WECHAT_APP_ID must match the AppID in the Mini Program project.'
    }
    if ([string]::IsNullOrWhiteSpace($localValues.WECHAT_APP_SECRET)) { throw 'Set WECHAT_APP_SECRET in .env.local.' }
    $env:WECHAT_APP_ID = $localValues.WECHAT_APP_ID
    $env:WECHAT_APP_SECRET = $localValues.WECHAT_APP_SECRET
}
if ($LiveAI) {
    $deepSeekKey = $localValues.API_KEY
    if ([string]::IsNullOrWhiteSpace($deepSeekKey)) { throw 'Set the DeepSeek API_KEY in .env.local.' }
    if ($deepSeekKey -match '^[0-9a-fA-F]{32}$') { $deepSeekKey = 'sk-' + $deepSeekKey }
    $env:API_KEY = $deepSeekKey
    $env:AI_PROVIDER = 'deepseek'
    $env:API_BASE_URL = 'https://api.deepseek.com'
    $env:MODEL_NAME = 'deepseek-flash'
}

Push-Location $projectRoot
try {
    & $python backend/manage.py runserver 127.0.0.1:8011
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
