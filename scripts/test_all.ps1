$ErrorActionPreference = 'Stop'
$repoDirectory = Split-Path -Parent $PSScriptRoot
$backendDirectory = Join-Path $repoDirectory 'backend'
$frontendDirectory = Join-Path $repoDirectory 'frontend'
$pythonExecutable = if ($env:PYTHON_BIN) { $env:PYTHON_BIN } else { Join-Path $backendDirectory '.venv-win/Scripts/python.exe' }
if (-not (Test-Path -LiteralPath $pythonExecutable)) { throw 'Chưa có venv. Hãy thực hiện bước cài đặt trong README.' }

function Invoke-Checked([string]$Program, [string[]]$CommandArguments) {
    # PowerShell 5.1 coi stderr của lệnh native là lỗi khi Stop; chỉ dựa vào exit code.
    $ErrorActionPreference = 'Continue'
    & $Program @CommandArguments
    if ($LASTEXITCODE -ne 0) { throw "Lệnh thất bại (exit $LASTEXITCODE): $Program $CommandArguments" }
}

$environmentNames = @('PYTHONPATH','PYTHONIOENCODING','PYTHONUTF8','MONGODB_URI','GEMINI_API_KEY','GOOGLE_API_KEY')
$originalEnvironment = @{}
foreach ($name in $environmentNames) { $originalEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
    $env:PYTHONIOENCODING = 'utf-8'
    $env:PYTHONUTF8 = '1'
    $env:PYTHONPATH = $backendDirectory
    # unittest/eval also disable real integrations before importing configuration.
    $env:MONGODB_URI = ''
    $env:GEMINI_API_KEY = ''
    $env:GOOGLE_API_KEY = ''
    Invoke-Checked $pythonExecutable @('-m','unittest','discover','-s',"$backendDirectory/tests",'-t',$backendDirectory,'-v')
    Invoke-Checked $pythonExecutable @('-m','unittest','discover','-s',"$repoDirectory/data/tests",'-v')
    Invoke-Checked $pythonExecutable @('-m','unittest','discover','-s',"$repoDirectory/eval/tests",'-v')
    Invoke-Checked $pythonExecutable @("$repoDirectory/eval/run_eval.py",'--label','latest','--check')
    Invoke-Checked $pythonExecutable @("$repoDirectory/eval/run_eval.py",'--golden',"$repoDirectory/eval/validation_questions.jsonl",'--label','validation_latest')
    Invoke-Checked 'npm.cmd' @('--prefix',$frontendDirectory,'test')
    Invoke-Checked 'npm.cmd' @('--prefix',$frontendDirectory,'run','lint')
    Invoke-Checked 'npm.cmd' @('--prefix',$frontendDirectory,'run','build')
} finally {
    foreach ($name in $environmentNames) { [Environment]::SetEnvironmentVariable($name, $originalEnvironment[$name], 'Process') }
}
