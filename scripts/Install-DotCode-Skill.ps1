$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$sourceDir = Join-Path $root 'skills\dotcode-dot-conversation'
$sourceSkill = Join-Path $sourceDir 'SKILL.md'
$sourceYaml = Join-Path $sourceDir 'agents\openai.yaml'
if (-not (Test-Path -LiteralPath $sourceSkill -PathType Leaf)) {
    throw 'skills/dotcode-dot-conversation/SKILL.md was not found.'
}
if (-not $HOME -or -not (Test-Path -LiteralPath $HOME -PathType Container)) {
    throw 'User home directory is not available.'
}

$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
if ($codexHome -notmatch '^(?:[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+)') {
    throw 'CODEX_HOME must be an absolute path.'
}
$targetDir = Join-Path $codexHome 'skills\dotcode-dot-conversation'
$targetAgentsDir = Join-Path $targetDir 'agents'
$null = New-Item -ItemType Directory -Path $targetAgentsDir -Force

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$baseContent = [System.IO.File]::ReadAllText($sourceSkill, $utf8NoBom).TrimEnd()
$escapedRoot = $root.Replace("'", "''")
$template = @'


## Local DotCode Checkout (Configured on Install)

Run all `dot-conversations.mts` commands from this local DotCode checkout root:

```powershell
Set-Location -LiteralPath '__DOTCODE_ROOT__'
```
'@
$localSection = $template.Replace('__DOTCODE_ROOT__', $escapedRoot)

[System.IO.File]::WriteAllText((Join-Path $targetDir 'SKILL.md'), ($baseContent + $localSection + "`n"), $utf8NoBom)
if (Test-Path -LiteralPath $sourceYaml -PathType Leaf) {
    $yamlContent = [System.IO.File]::ReadAllText($sourceYaml, $utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $targetAgentsDir 'openai.yaml'), $yamlContent, $utf8NoBom)
}

Write-Output $targetDir
