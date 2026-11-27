param(
  [Parameter(Mandatory = $true)]
  [string]$InstallRoot
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$programData = if ($env:PROGRAMDATA) { $env:PROGRAMDATA } else { 'C:\ProgramData' }
$dataRoot = Join-Path $programData 'GymFlow'
$logDirectory = Join-Path $dataRoot 'logs'
$postgresLogDirectory = Join-Path $logDirectory 'postgresql'
$logPath = Join-Path $logDirectory 'installer.log'
$postgresRoot = Join-Path $env:ProgramFiles 'GymFlow\PostgreSQL\18.7'
$postgresData = Join-Path $dataRoot 'PostgreSQL\data'
$serviceName = 'GymFlowPostgreSQL18'
$postgresPort = 0
$apiPort = 3000
$electronExe = Join-Path $InstallRoot 'GymFlow Reception.exe'
$resources = Join-Path $InstallRoot 'resources'
$postgresPackage = Join-Path $resources 'postgres'
$serverPackage = Join-Path $resources 'server'
$migrationEnvPath = Join-Path $dataRoot 'migration.env'
$runtimeEnvPath = Join-Path $dataRoot '.env'
$initialInstallationPath = Join-Path $dataRoot 'reception-installation.json'
$setupCompletePath = Join-Path $dataRoot '.setup-complete'
$apiPortPath = Join-Path $dataRoot 'api-port.txt'
$secrets = @()
$freshInstall = $false
$registeredDatabaseService = $false
$createdPostgresData = $false
$registeredApiTask = $false
$createdFirewallRule = $false
$createdApiPortFile = $false
$createdApiRunner = $false
$setupFinalized = $false
$progressForm = $null
$progressBar = $null
$progressStageLabel = $null
$progressStatusLabel = $null
$progressStageCount = 8

function Write-InstallLog([string]$Message) {
  $timestamp = [DateTime]::UtcNow.ToString('o')
  Add-Content -LiteralPath $logPath -Value "[$timestamp] $Message" -Encoding UTF8
}

function Initialize-InstallProgress {
  Add-Type -AssemblyName System.Drawing
  [Windows.Forms.Application]::EnableVisualStyles()

  $script:progressForm = New-Object Windows.Forms.Form
  $script:progressForm.Text = 'Instalação do GymFlow Reception'
  $script:progressForm.StartPosition = 'CenterScreen'
  $script:progressForm.FormBorderStyle = 'FixedDialog'
  $script:progressForm.MaximizeBox = $false
  $script:progressForm.MinimizeBox = $false
  $script:progressForm.ControlBox = $false
  $script:progressForm.ClientSize = New-Object Drawing.Size(520, 148)

  $script:progressStageLabel = New-Object Windows.Forms.Label
  $script:progressStageLabel.Text = 'Etapa 1 de 8'
  $script:progressStageLabel.Font = New-Object Drawing.Font('Segoe UI', 11, [Drawing.FontStyle]::Bold)
  $script:progressStageLabel.Location = New-Object Drawing.Point(22, 18)
  $script:progressStageLabel.Size = New-Object Drawing.Size(476, 24)
  $script:progressForm.Controls.Add($script:progressStageLabel)

  $script:progressStatusLabel = New-Object Windows.Forms.Label
  $script:progressStatusLabel.Text = 'A preparar a instalação...'
  $script:progressStatusLabel.Font = New-Object Drawing.Font('Segoe UI', 9)
  $script:progressStatusLabel.Location = New-Object Drawing.Point(22, 49)
  $script:progressStatusLabel.Size = New-Object Drawing.Size(476, 22)
  $script:progressForm.Controls.Add($script:progressStatusLabel)

  $script:progressBar = New-Object Windows.Forms.ProgressBar
  $script:progressBar.Location = New-Object Drawing.Point(22, 86)
  $script:progressBar.Size = New-Object Drawing.Size(476, 20)
  $script:progressBar.Minimum = 0
  $script:progressBar.Maximum = $script:progressStageCount
  $script:progressBar.Step = 1
  $script:progressBar.Style = [Windows.Forms.ProgressBarStyle]::Blocks
  $script:progressForm.Controls.Add($script:progressBar)

  $script:progressForm.Show()
  $script:progressForm.Activate()
  [Windows.Forms.Application]::DoEvents()
}

function Set-InstallProgress([int]$Stage, [string]$Status) {
  if (-not $script:progressForm -or $script:progressForm.IsDisposed) { return }
  $script:progressStageLabel.Text = "Etapa $Stage de $script:progressStageCount"
  $script:progressStatusLabel.Text = $Status
  $script:progressBar.Value = $Stage - 1
  [Windows.Forms.Application]::DoEvents()
}

function Complete-InstallProgress([int]$Stage, [string]$Status) {
  if (-not $script:progressForm -or $script:progressForm.IsDisposed) { return }
  $script:progressStageLabel.Text = "Etapa $Stage de $script:progressStageCount"
  $script:progressStatusLabel.Text = $Status
  $script:progressBar.Value = $Stage
  [Windows.Forms.Application]::DoEvents()
}

function Close-InstallProgress {
  if ($script:progressForm -and -not $script:progressForm.IsDisposed) {
    $script:progressForm.Close()
    $script:progressForm.Dispose()
  }
}

function Protect-LogMessage([string]$Message) {
  foreach ($secret in $secrets) {
    if ($secret) { $Message = $Message.Replace($secret, '[REDACTED]') }
  }
  return ($Message -replace '(?i)(postgres(?:ql)?://[^:\s/@]+:)[^@\s/]+@', '$1[REDACTED]@')
}

function Set-RestrictedAcl([string]$Path) {
  $inheritance = if (Test-Path -LiteralPath $Path -PathType Container) {
    '(OI)(CI)'
  } else {
    ''
  }
  $rules = @("*S-1-5-18:${inheritance}F", "*S-1-5-32-544:${inheritance}F")
  if ($inheritance) { $rules += '*S-1-5-32-545:(X)' }
  & icacls.exe $Path /inheritance:r /grant:r $rules | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Não foi possível proteger a pasta de dados do GymFlow." }
}

# initdb and the PostgreSQL service run without administrator rights, so they need explicit access.
function Grant-AccessRecursive([string]$Path, [string[]]$Sids, [string]$Permission, [switch]$ResetInheritance) {
  $rules = @($Sids | ForEach-Object { "*${_}:(OI)(CI)$Permission" })
  $arguments = @($Path)
  if ($ResetInheritance) { $arguments += '/inheritance:r' }
  $arguments += @('/grant:r') + $rules
  & icacls.exe @arguments | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Não foi possível configurar as permissões do PostgreSQL do GymFlow.' }
}

# Never deletes data: an unconfigured data folder from a failed attempt is renamed and kept.
function Move-IncompletePostgresData {
  if (-not (Test-Path -LiteralPath $postgresData)) { return }
  if (-not (Get-ChildItem -LiteralPath $postgresData -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { return }
  $target = "$postgresData.incomplete-$([DateTime]::UtcNow.ToString('yyyyMMddHHmmss'))"
  try {
    Move-Item -LiteralPath $postgresData -Destination $target -ErrorAction Stop
  } catch {
    & takeown.exe /F $postgresData /R /D Y | Out-Null
    & icacls.exe $postgresData /grant:r '*S-1-5-32-544:(OI)(CI)F' /T /C | Out-Null
    Move-Item -LiteralPath $postgresData -Destination $target -ErrorAction Stop
  }
  Write-InstallLog "A previous incomplete database folder was kept at $target."
}

function New-RandomHex([int]$ByteCount = 32) {
  $bytes = New-Object byte[] $ByteCount
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
  return ([BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant())
}

function ConvertTo-SqlLiteral([string]$Value) {
  return "'" + $Value.Replace("'", "''") + "'"
}

function ConvertTo-EnvValue([string]$Value) {
  return '"' + $Value.Replace('\', '\\').Replace('"', '\"').Replace("`r", '').Replace("`n", '') + '"'
}

function Test-PortAvailable([int]$Port) {
  if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    return $false
  }
  $listener = $null
  try {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Any, $Port)
    $listener.Start()
    return $true
  } catch [Net.Sockets.SocketException] {
    return $false
  } finally {
    if ($listener) { $listener.Stop() }
  }
}

function Find-AvailablePort([int[]]$Candidates) {
  foreach ($port in $Candidates) {
    if (Test-PortAvailable $port) { return $port }
  }
  throw 'Não foi encontrada uma porta livre para o GymFlow. Contacte o suporte.'
}

function ConvertTo-CommandArgument([string]$Value) {
  if ($Value.Length -gt 0 -and $Value -notmatch '[\s"]') { return $Value }
  return '"' + (($Value -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1') + '"'
}

function Invoke-Tool([string]$Executable, [string[]]$Arguments, [string]$Failure) {
  $startInfo = New-Object Diagnostics.ProcessStartInfo
  $startInfo.FileName = $Executable
  $startInfo.Arguments = (@($Arguments | ForEach-Object { ConvertTo-CommandArgument $_ }) -join ' ')
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $startInfo.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
  $startInfo.RedirectStandardOutput = $true
  $startInfo.RedirectStandardError = $true

  $process = New-Object Diagnostics.Process
  $process.StartInfo = $startInfo
  try {
    [void]$process.Start()
    $outputTask = $process.StandardOutput.ReadToEndAsync()
    $errorTask = $process.StandardError.ReadToEndAsync()
    while (-not $process.HasExited) {
      [Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 100
    }
    $process.WaitForExit()
    $output = $outputTask.Result + "`n" + $errorTask.Result
    $exitCode = $process.ExitCode
  } catch {
    throw "Não foi possível executar $Executable. $($_.Exception.Message)"
  } finally {
    $process.Dispose()
  }

  foreach ($line in ($output -split "`r?`n")) {
    if ($line.Trim()) { Write-InstallLog (Protect-LogMessage $line) }
  }
  if ($exitCode -ne 0) { throw "$Failure Código de saída: $exitCode." }
}

function Read-InitialGymDetails {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  [Windows.Forms.Application]::EnableVisualStyles()

  $form = New-Object Windows.Forms.Form
  $form.Text = 'Configuração inicial do GymFlow'
  $form.StartPosition = 'CenterScreen'
  $form.FormBorderStyle = 'FixedDialog'
  $form.MaximizeBox = $false
  $form.MinimizeBox = $false
  $form.ClientSize = New-Object Drawing.Size(500, 400)

  $title = New-Object Windows.Forms.Label
  $title.Text = 'Crie o ginásio e a conta Super Admin'
  $title.Font = New-Object Drawing.Font('Segoe UI', 13, [Drawing.FontStyle]::Bold)
  $title.Location = New-Object Drawing.Point(18, 16)
  $title.Size = New-Object Drawing.Size(460, 28)
  $form.Controls.Add($title)

  $fields = @(
    @{ Key = 'GymName'; Label = 'Nome do ginásio'; Top = 58; Secret = $false },
    @{ Key = 'Username'; Label = 'Nome de utilizador'; Top = 112; Secret = $false },
    @{ Key = 'Email'; Label = 'Email do Super Admin'; Top = 166; Secret = $false },
    @{ Key = 'Password'; Label = 'Palavra-passe (mínimo 12 caracteres)'; Top = 220; Secret = $true },
    @{ Key = 'Confirm'; Label = 'Confirmar palavra-passe'; Top = 274; Secret = $true }
  )
  $controls = @{}
  foreach ($field in $fields) {
    $label = New-Object Windows.Forms.Label
    $label.Text = $field.Label
    $label.Location = New-Object Drawing.Point(20, $field.Top)
    $label.Size = New-Object Drawing.Size(450, 18)
    $form.Controls.Add($label)

    $input = New-Object Windows.Forms.TextBox
    $input.Location = New-Object Drawing.Point(20, ($field.Top + 20))
    $input.Size = New-Object Drawing.Size(455, 25)
    $input.Font = New-Object Drawing.Font('Segoe UI', 10)
    $input.UseSystemPasswordChar = $field.Secret
    $form.Controls.Add($input)
    $controls[$field.Key] = $input
  }

  $ok = New-Object Windows.Forms.Button
  $ok.Text = 'Configurar'
  $ok.Location = New-Object Drawing.Point(285, 345)
  $ok.Size = New-Object Drawing.Size(90, 32)
  $ok.DialogResult = [Windows.Forms.DialogResult]::OK
  $cancel = New-Object Windows.Forms.Button
  $cancel.Text = 'Cancelar'
  $cancel.Location = New-Object Drawing.Point(385, 345)
  $cancel.Size = New-Object Drawing.Size(90, 32)
  $cancel.DialogResult = [Windows.Forms.DialogResult]::Cancel
  $form.AcceptButton = $ok
  $form.CancelButton = $cancel
  $form.Controls.AddRange(@($ok, $cancel))

  while ($true) {
    if ($form.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) {
      $form.Dispose()
      throw 'A configuração inicial foi cancelada.'
    }
    $result = @{
      GymName = $controls.GymName.Text.Trim()
      Username = $controls.Username.Text.Trim().ToLowerInvariant()
      Email = $controls.Email.Text.Trim().ToLowerInvariant()
      Password = $controls.Password.Text
      Confirm = $controls.Confirm.Text
    }
    if ($result.GymName.Length -lt 2 -or $result.GymName.Length -gt 120) {
      [void][Windows.Forms.MessageBox]::Show('O nome do ginásio deve ter entre 2 e 120 caracteres.')
      continue
    }
    if ($result.Username -notmatch '^[a-z0-9._-]{3,64}$') {
      [void][Windows.Forms.MessageBox]::Show('O utilizador deve ter 3 a 64 caracteres: letras sem acentos, números, ponto, hífen ou underscore.')
      continue
    }
    if ($result.Email -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') {
      [void][Windows.Forms.MessageBox]::Show('Indique um email válido.')
      continue
    }
    if ($result.Password.Length -lt 12 -or $result.Password.Length -gt 256) {
      [void][Windows.Forms.MessageBox]::Show('A palavra-passe deve ter entre 12 e 256 caracteres.')
      continue
    }
    if ($result.Password -cne $result.Confirm) {
      [void][Windows.Forms.MessageBox]::Show('As palavras-passe não coincidem.')
      continue
    }
    $form.Dispose()
    return $result
  }
}

function Invoke-NodeScript([string]$ScriptPath, [string[]]$Arguments, [string]$Failure) {
  Invoke-Tool $electronExe (@($ScriptPath) + $Arguments) $Failure
}

try {
  New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
  Write-InstallLog 'Reception first-run setup started.'
  $installIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
  Write-InstallLog "Running as $($installIdentity.Name); elevated: $(([Security.Principal.WindowsPrincipal]$installIdentity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))."
  Initialize-InstallProgress
  Set-InstallProgress 1 'A validar os componentes necessários...'

  $vcredist = Join-Path $postgresPackage 'installers\vcredist_x64.exe'
  if (-not (Test-Path -LiteralPath $vcredist)) {
    throw 'Falta o redistribuível Microsoft Visual C++ x64 incluído no instalador.'
  }
  $vcRuntime = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64' -ErrorAction SilentlyContinue
  if (-not $vcRuntime -or $vcRuntime.Installed -ne 1 -or $vcRuntime.Major -lt 14) {
    Invoke-Tool $vcredist @('/install', '/quiet', '/norestart') 'Falha ao instalar o runtime Microsoft Visual C++.'
  }
  Complete-InstallProgress 1 'Componentes necessários verificados.'

  Set-InstallProgress 2 'A preparar as pastas protegidas e o PostgreSQL...'
  New-Item -ItemType Directory -Path $dataRoot -Force | Out-Null
  New-Item -ItemType Directory -Path $postgresLogDirectory -Force | Out-Null
  New-Item -ItemType Directory -Path $postgresRoot -Force | Out-Null
  if (-not (Test-Path -LiteralPath (Join-Path $postgresRoot 'bin\postgres.exe'))) {
    Copy-Item -Path (Join-Path $postgresPackage '*') -Destination $postgresRoot -Recurse -Force
  }
  Set-RestrictedAcl $dataRoot
  Set-RestrictedAcl $logDirectory
  Set-RestrictedAcl $postgresLogDirectory
  Complete-InstallProgress 2 'Pastas e ficheiros protegidos.'

  $initdb = Join-Path $postgresRoot 'bin\initdb.exe'
  $pgCtl = Join-Path $postgresRoot 'bin\pg_ctl.exe'
  $psql = Join-Path $postgresRoot 'bin\psql.exe'
  if (-not (Test-Path -LiteralPath $runtimeEnvPath)) {
    Set-InstallProgress 3 'A verificar a instalação e a preparar a base de dados...'
    $existingService = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if ($existingService) {
      throw 'Já existe um serviço PostgreSQL do GymFlow sem configuração completa. Nenhuma base de dados existente foi alterada; contacte o suporte.'
    }
    Move-IncompletePostgresData
    # Without the protected .env there is no usable configuration or database: these are remnants of a failed attempt.
    if (Get-ScheduledTask -TaskName 'GymFlow API' -ErrorAction SilentlyContinue) {
      Stop-ScheduledTask -TaskName 'GymFlow API' -ErrorAction SilentlyContinue
      Unregister-ScheduledTask -TaskName 'GymFlow API' -Confirm:$false -ErrorAction SilentlyContinue
      Write-InstallLog 'Removed a leftover GymFlow API task from a failed attempt.'
    }
    Get-NetFirewallRule -DisplayName 'GymFlow API (Private LAN)' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
    $previousFiles = @($apiPortPath, $migrationEnvPath, $initialInstallationPath, $setupCompletePath, (Join-Path $dataRoot 'start-api.ps1'), (Join-Path $dataRoot 'initdb-password.tmp'), (Join-Path $dataRoot 'bootstrap-database.tmp.sql'))
    foreach ($leftover in ($previousFiles | Where-Object { Test-Path -LiteralPath $_ })) {
      & takeown.exe /F $leftover | Out-Null
      & icacls.exe $leftover /grant:r '*S-1-5-32-544:F' | Out-Null
      Remove-Item -LiteralPath $leftover -Force -ErrorAction SilentlyContinue
      if (Test-Path -LiteralPath $leftover) { throw 'Não foi possível remover ficheiros de uma tentativa de instalação anterior. Contacte o suporte.' }
      Write-InstallLog "Removed leftover file from a failed attempt: $(Split-Path -Leaf $leftover)."
    }
    if (Get-ScheduledTask -TaskName 'GymFlow API' -ErrorAction SilentlyContinue) {
      throw 'Não foi possível remover a tarefa GymFlow API de uma tentativa anterior. Contacte o suporte.'
    }    $postgresPort = Find-AvailablePort (55432..55531)
    $apiPort = Find-AvailablePort (@(3000) + @(31000..31099))
    Write-InstallLog "Selected isolated PostgreSQL port $postgresPort and API port $apiPort."
    $freshInstall = $true

    Set-InstallProgress 3 'A aguardar os dados do ginásio e da conta Super Admin...'
    $details = Read-InitialGymDetails
    $gymSlug = $details.GymName.Normalize([Text.NormalizationForm]::FormD) -replace '\p{Mn}', ''
    $gymSlug = ($gymSlug.ToLowerInvariant() -replace '[^a-z0-9]+', '-').Trim('-')
    if ($gymSlug.Length -lt 2 -or $gymSlug.Length -gt 64) {
      throw 'Não foi possível converter o nome do ginásio num identificador válido para a base de dados.'
    }

    $postgresPassword = New-RandomHex
    $migrationPassword = New-RandomHex
    $runtimePassword = New-RandomHex
    $jwtSecret = New-RandomHex
    $credentialPepper = New-RandomHex
    $backupPassword = New-RandomHex
    $backupKey = New-RandomHex
    $secrets = @($postgresPassword, $migrationPassword, $runtimePassword, $jwtSecret, $credentialPepper, $backupPassword, $backupKey, $details.Password)

    if (-not (Test-Path -LiteralPath $postgresData)) {
      New-Item -ItemType Directory -Path $postgresData -Force | Out-Null
    }
    $createdPostgresData = $true
    $currentUserSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $databaseSids = @('S-1-5-18', 'S-1-5-32-544', 'S-1-5-20')
    Grant-AccessRecursive $postgresData ($databaseSids + $currentUserSid) 'F' -ResetInheritance
    $passwordFile = Join-Path $dataRoot 'initdb-password.tmp'
    [IO.File]::WriteAllText($passwordFile, $postgresPassword, [Text.UTF8Encoding]::new($false))
    Set-RestrictedAcl $passwordFile
    & icacls.exe $passwordFile /grant:r "*${currentUserSid}:R" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível preparar o ficheiro temporário da base de dados.' }

    Set-InstallProgress 3 'A inicializar a base de dados local...'
    Invoke-Tool $initdb @('-D', $postgresData, '-U', 'postgres', "--pwfile=$passwordFile", '--auth-local=scram-sha-256', '--auth-host=scram-sha-256', '--encoding=UTF8', '--locale=C', '--no-instructions') 'Falha ao inicializar a base de dados PostgreSQL.'
    Remove-Item -LiteralPath $passwordFile -Force
    Grant-AccessRecursive $postgresLogDirectory @('S-1-5-20') 'M'

    $postgresConfig = Join-Path $postgresData 'postgresql.conf'
    $escapedPostgresLogDirectory = $postgresLogDirectory.Replace('\', '/').Replace("'", "''")
    $postgresSettings = @"

listen_addresses = '127.0.0.1'
port = $postgresPort
timezone = 'Africa/Maputo'
logging_collector = on
log_directory = '$escapedPostgresLogDirectory'
log_filename = 'postgresql-%Y-%m-%d_%H%M%S.log'
log_rotation_age = '1d'
log_rotation_size = '10MB'
"@
    Add-Content -LiteralPath $postgresConfig -Value $postgresSettings -Encoding ASCII
    # The data folder ACL is inherited by every file; dropping the installing user here propagates automatically.
    $isElevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($isElevated -and $databaseSids -notcontains $currentUserSid) {
      & icacls.exe $postgresData /remove:g "*$currentUserSid" /T /C | Out-Null
      if ($LASTEXITCODE -ne 0) { throw 'Não foi possível restringir as permissões da base de dados GymFlow.' }
    }
    Invoke-Tool $pgCtl @('register', '-N', $serviceName, '-D', $postgresData, '-S', 'auto', '-o', "-h 127.0.0.1 -p $postgresPort") 'Não foi possível registar o serviço PostgreSQL do GymFlow.'
    $registeredDatabaseService = $true
    Start-Service -Name $serviceName
    for ($attempt = 0; $attempt -lt 60 -and (Get-Service -Name $serviceName).Status -ne 'Running'; $attempt++) {
      [Windows.Forms.Application]::DoEvents()
      Start-Sleep -Seconds 1
    }
    if ((Get-Service -Name $serviceName).Status -ne 'Running') {
      throw 'O serviço PostgreSQL do GymFlow não iniciou dentro de 60 segundos.'
    }
    Complete-InstallProgress 3 'Base de dados local inicializada.'

    Set-InstallProgress 4 'A criar a base de dados e as permissões...'
    $env:PGPASSWORD = $postgresPassword
    $sqlPath = Join-Path $dataRoot 'bootstrap-database.tmp.sql'
    $sql = @"
CREATE ROLE gymflow_migrator LOGIN NOCREATEDB NOCREATEROLE BYPASSRLS PASSWORD $(ConvertTo-SqlLiteral $migrationPassword);
CREATE ROLE gymflow_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD $(ConvertTo-SqlLiteral $runtimePassword);
CREATE ROLE gymflow_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS PASSWORD $(ConvertTo-SqlLiteral $backupPassword);
GRANT pg_read_all_data TO gymflow_backup;
CREATE DATABASE gymflow OWNER gymflow_migrator;
"@
    [IO.File]::WriteAllText($sqlPath, $sql, [Text.UTF8Encoding]::new($false))
    Set-RestrictedAcl $sqlPath
    Invoke-Tool $psql @('-w', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', "$postgresPort", '-U', 'postgres', '-d', 'postgres', '-f', $sqlPath) 'Não foi possível criar os utilizadores da base de dados GymFlow.'
    Remove-Item -LiteralPath $sqlPath -Force

    $permissionsSql = @'
GRANT CONNECT ON DATABASE gymflow TO gymflow_backup;
GRANT CONNECT ON DATABASE gymflow TO gymflow_app;
GRANT USAGE ON SCHEMA public TO gymflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gymflow_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gymflow_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO gymflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE gymflow_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gymflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE gymflow_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO gymflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE gymflow_migrator IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO gymflow_app;
'@
    [IO.File]::WriteAllText($sqlPath, $permissionsSql, [Text.UTF8Encoding]::new($false))
    $env:PGPASSWORD = $postgresPassword
    Invoke-Tool $psql @('-w', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', "$postgresPort", '-U', 'postgres', '-d', 'gymflow', '-f', $sqlPath) 'Não foi possível configurar as permissões da base de dados.'
    Remove-Item -LiteralPath $sqlPath -Force
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue

    $runtimeUrl = "postgresql://gymflow_app:$runtimePassword@127.0.0.1:$postgresPort/gymflow?schema=public"
    $migrationUrl = "postgresql://gymflow_migrator:$migrationPassword@127.0.0.1:$postgresPort/gymflow?schema=public"
    $backupDir = Join-Path $dataRoot 'backups'
    New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
    Set-RestrictedAcl $backupDir
    $envLines = @(
      "PORT=$apiPort"
      'NODE_ENV=production'
      "DATABASE_URL=$runtimeUrl"
      "JWT_SECRET=$jwtSecret"
      "CREDENTIALS_PEPPER=$credentialPepper"
      'JWT_EXPIRES_IN=8h'
      'PIN_ALLOWED_CIDRS=127.0.0.1/32,::1/128'
      'PIN_ALLOWED_CLIENT_ORIGINS=gymflow://app'
      'CLIENT_URL=gymflow://app'
      'TZ=Africa/Maputo'
      "DEFAULT_GYM_NAME=$(ConvertTo-EnvValue $details.GymName)"
      "DEFAULT_GYM_SLUG=$gymSlug"
      "BACKUP_DIR=$backupDir"
      "BACKUP_ENCRYPTION_KEY=$backupKey"
      "BACKUP_DATABASE_URL=postgresql://gymflow_backup:$backupPassword@127.0.0.1:$postgresPort/gymflow?schema=public"
      "PG_DUMP_PATH=$(Join-Path $postgresRoot 'bin\pg_dump.exe')"
      'BACKUP_HOUR=2'
    )
    [IO.File]::WriteAllLines($runtimeEnvPath, $envLines, [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText($migrationEnvPath, "MIGRATION_DATABASE_URL=$migrationUrl`n", [Text.UTF8Encoding]::new($false))
    Set-RestrictedAcl $runtimeEnvPath
    Set-RestrictedAcl $migrationEnvPath
    Complete-InstallProgress 4 'Base de dados e permissões configuradas.'

    $env:NODE_ENV = 'production'
    $env:GYMFLOW_ENV_PATH = $runtimeEnvPath
    $env:DATABASE_URL = $runtimeUrl
    $env:MIGRATION_DATABASE_URL = $migrationUrl
    $env:ELECTRON_RUN_AS_NODE = '1'
    $env:DEFAULT_GYM_NAME = $details.GymName
    $env:DEFAULT_GYM_SLUG = $gymSlug
    $env:DEFAULT_ADMIN_USERNAME = $details.Username
    $env:DEFAULT_ADMIN_EMAIL = $details.Email
    $env:DEFAULT_ADMIN_PASSWORD = $details.Password
    $prismaCli = Join-Path $serverPackage 'node_modules\prisma\build\index.js'
    $schema = Join-Path $serverPackage 'prisma\schema.prisma'
    Set-InstallProgress 5 'A aplicar atualizações e criar a conta Super Admin...'
    Invoke-NodeScript $prismaCli @('migrate', 'deploy', '--schema', $schema) 'Falha ao atualizar a base de dados GymFlow.'
    Invoke-NodeScript (Join-Path $serverPackage 'dist\seed.js') @() 'Não foi possível criar a conta inicial de Super Admin.'
    $env:GYMFLOW_RECEPTION_INSTALLATION_FILE = $initialInstallationPath
    $env:DEFAULT_GYM_SLUG = $gymSlug
    Invoke-NodeScript (Join-Path $serverPackage 'scripts\bootstrap-reception-installation.mjs') @() 'Não foi possível pré-ativar a instalação Reception.'
    & icacls.exe $initialInstallationPath /inheritance:r /grant:r '*S-1-5-18:R' '*S-1-5-32-544:R' '*S-1-5-32-545:R' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível proteger a identidade pré-ativada da Reception.' }
    foreach ($name in @('DEFAULT_ADMIN_PASSWORD', 'MIGRATION_DATABASE_URL')) {
      Remove-Item "Env:\$name" -ErrorAction SilentlyContinue
    }
    $details.Password = $null
    $details.Confirm = $null
    $envLines = $null
    $sql = $null
    $permissionsSql = $null
    Complete-InstallProgress 5 'Base de dados e conta inicial configuradas.'
  }
  elseif (Test-Path -LiteralPath $setupCompletePath) {
    Set-InstallProgress 3 'A preservar a base de dados existente...'
    Write-InstallLog 'Existing GymFlow database detected; preserving it and applying pending migrations.'
    $runtimeUrlLine = Get-Content -LiteralPath $runtimeEnvPath | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
    $migrationUrlLine = Get-Content -LiteralPath $migrationEnvPath | Where-Object { $_ -match '^MIGRATION_DATABASE_URL=' } | Select-Object -First 1
    $apiPortLine = Get-Content -LiteralPath $runtimeEnvPath | Where-Object { $_ -match '^PORT=' } | Select-Object -First 1
    if (-not $runtimeUrlLine -or -not $migrationUrlLine) { throw 'Faltam URLs da base de dados na configuração protegida do GymFlow.' }
    if (-not $apiPortLine -or $apiPortLine -notmatch '^PORT=(\d+)$' -or [int]$Matches[1] -lt 1 -or [int]$Matches[1] -gt 65535) {
      throw 'A porta da API na configuração protegida do GymFlow é inválida.'
    }
    $apiPort = [int]$Matches[1]
    Stop-ScheduledTask -TaskName 'GymFlow API' -ErrorAction SilentlyContinue
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
      $apiListener = Get-NetTCPConnection -LocalPort $apiPort -State Listen -ErrorAction SilentlyContinue
      if (-not $apiListener) { break }
      [Windows.Forms.Application]::DoEvents()
      Start-Sleep -Seconds 1
    }
    if (Get-NetTCPConnection -LocalPort $apiPort -State Listen -ErrorAction SilentlyContinue) {
      throw 'Não foi possível parar a API GymFlow em segurança para atualizar a base de dados.'
    }
    $env:DATABASE_URL = $runtimeUrlLine.Substring('DATABASE_URL='.Length).Trim('"')
    $env:MIGRATION_DATABASE_URL = $migrationUrlLine.Substring('MIGRATION_DATABASE_URL='.Length).Trim('"')
    $env:NODE_ENV = 'production'
    $env:ELECTRON_RUN_AS_NODE = '1'
    $prismaCli = Join-Path $serverPackage 'node_modules\prisma\build\index.js'
    $schema = Join-Path $serverPackage 'prisma\schema.prisma'
    Set-InstallProgress 3 'A validar a base de dados existente...'
    Complete-InstallProgress 3 'Base de dados existente preservada.'
    Complete-InstallProgress 4 'Configuração da base de dados preservada.'
    Set-InstallProgress 5 'A aplicar atualizações da base de dados...'
    Invoke-NodeScript $prismaCli @('migrate', 'deploy', '--schema', $schema) 'Falha ao atualizar a base de dados GymFlow.'
    Complete-InstallProgress 5 'Atualizações aplicadas.'
  }
  else {
    throw 'A configuração inicial anterior está incompleta. Preserve a pasta de dados GymFlow e contacte o suporte antes de tentar novamente.'
  }

  $apiRunner = Join-Path $dataRoot 'start-api.ps1'
  Set-InstallProgress 6 'A configurar o arranque automático e a rede local...'
  [IO.File]::WriteAllText($apiPortPath, "$apiPort", [Text.UTF8Encoding]::new($false))
  if ($freshInstall) { $createdApiPortFile = $true }
  & icacls.exe $apiPortPath /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F' '*S-1-5-32-545:R' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Não foi possível proteger a configuração da porta da API.' }
  $escapedExe = $electronExe.Replace("'", "''")
  $escapedEntry = (Join-Path $serverPackage 'dist\bootstrap.js').Replace("'", "''")
  $escapedEnv = $runtimeEnvPath.Replace("'", "''")
  $escapedApiLog = (Join-Path $logDirectory 'api-process.log').Replace("'", "''")
  $escapedApiErrorLog = (Join-Path $logDirectory 'api-process-error.log').Replace("'", "''")
  $escapedApiOutLog = (Join-Path $logDirectory 'api-process-output.log').Replace("'", "''")
  $escapedLogDirectory = $logDirectory.Replace("'", "''")
  $runner = @"
`$ErrorActionPreference = 'Continue'
`$env:NODE_ENV = 'production'
`$env:GYMFLOW_ENV_PATH = '$escapedEnv'
`$env:GYMFLOW_LOG_DIR = '$escapedLogDirectory'
`$env:CLIENT_URL = 'gymflow://app'
`$env:ELECTRON_RUN_AS_NODE = '1'
Add-Content -LiteralPath '$escapedApiLog' -Value "[`$([DateTime]::UtcNow.ToString('o'))] API runner started as `$([Security.Principal.WindowsIdentity]::GetCurrent().Name)."
`$process = Start-Process -FilePath '$escapedExe' -ArgumentList '"$escapedEntry"' -NoNewWindow -Wait -PassThru -RedirectStandardOutput '$escapedApiOutLog' -RedirectStandardError '$escapedApiErrorLog'
Add-Content -LiteralPath '$escapedApiLog' -Value "[`$([DateTime]::UtcNow.ToString('o'))] API process exited with code `$(`$process.ExitCode)."
exit `$process.ExitCode
"@
  [IO.File]::WriteAllText($apiRunner, $runner, [Text.UTF8Encoding]::new($false))
  if ($freshInstall) { $createdApiRunner = $true }
  $powershellExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $action = New-ScheduledTaskAction -Execute $powershellExe -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$apiRunner`""
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName 'GymFlow API' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  $registeredApiTask = $true

  $firewallRule = Get-NetFirewallRule -DisplayName 'GymFlow API (Private LAN)' -ErrorAction SilentlyContinue
  if (-not $firewallRule) {
    New-NetFirewallRule -DisplayName 'GymFlow API (Private LAN)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $apiPort -Profile Private -Program $electronExe | Out-Null
    $createdFirewallRule = $true
  }
  Complete-InstallProgress 6 'Arranque automático e rede configurados.'

  Set-InstallProgress 7 'A iniciar e verificar a API local...'
  Start-ScheduledTask -TaskName 'GymFlow API'
  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    try {
      $response = Invoke-WebRequest -Uri "http://127.0.0.1:$apiPort/health/ready" -UseBasicParsing -TimeoutSec 2
      if ($response.StatusCode -eq 200 -and ($response.Content | ConvertFrom-Json).status -eq 'ready') { $ready = $true; break }
    } catch {
      Write-InstallLog "Waiting for API readiness: $(Protect-LogMessage $_.Exception.Message)"
    }
    [Windows.Forms.Application]::DoEvents()
    Start-Sleep -Seconds 1
  }
  if (-not $ready) {
    try {
      $taskInfo = Get-ScheduledTaskInfo -TaskName 'GymFlow API' -ErrorAction Stop
      Write-InstallLog "API task state: $((Get-ScheduledTask -TaskName 'GymFlow API').State); last result: $($taskInfo.LastTaskResult); last run: $($taskInfo.LastRunTime)."
    } catch { Write-InstallLog "Could not read API task state: $(Protect-LogMessage $_.Exception.Message)" }
    foreach ($apiLogName in 'api-process.log', 'api-process-error.log', 'api-process-output.log', 'gymflow-api.log') {
      $apiLogPath = Join-Path $logDirectory $apiLogName
      if (Test-Path -LiteralPath $apiLogPath) {
        Write-InstallLog "--- $apiLogName (last lines) ---"
        Get-Content -LiteralPath $apiLogPath -Tail 15 -ErrorAction SilentlyContinue | ForEach-Object { Write-InstallLog (Protect-LogMessage $_) }
      } else {
        Write-InstallLog "$apiLogName was not created."
      }
    }
    throw 'A API GymFlow não ficou pronta. Verifique os registos da API antes de tentar novamente.'
  }
  Complete-InstallProgress 7 'API local pronta.'

  Set-InstallProgress 8 'A finalizar a instalação...'
  if (-not (Test-Path -LiteralPath $setupCompletePath)) {
    [IO.File]::WriteAllText($setupCompletePath, 'complete', [Text.UTF8Encoding]::new($false))
    Set-RestrictedAcl $setupCompletePath
  }
  $setupFinalized = $true
  Complete-InstallProgress 8 'Instalação concluída.'
  Write-InstallLog 'Reception setup completed; database and API are ready.'
  Close-InstallProgress
  [void][Windows.Forms.MessageBox]::Show("GymFlow está configurado. A base de dados e a API local estão prontas na porta $apiPort. Reinicie o computador para validar o arranque automático.", 'GymFlow')
  exit 0
}
catch {
  $message = $_.Exception.Message
  $message = Protect-LogMessage $message
  if ($script:progressStageLabel -and -not $script:progressForm.IsDisposed) {
    $message = "$($script:progressStageLabel.Text): $($script:progressStatusLabel.Text). $message"
  }
  Close-InstallProgress
  if ($freshInstall -and -not $setupFinalized) {
    try {
      if ($registeredApiTask) {
        Stop-ScheduledTask -TaskName 'GymFlow API' -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName 'GymFlow API' -Confirm:$false -ErrorAction SilentlyContinue
      }
      if ($createdFirewallRule) {
        Remove-NetFirewallRule -DisplayName 'GymFlow API (Private LAN)' -ErrorAction SilentlyContinue
      }
      if ($registeredDatabaseService) {
        Stop-Service -Name $serviceName -Force -ErrorAction SilentlyContinue
        & $pgCtl unregister -N $serviceName | Out-Null
      }
      if (($registeredDatabaseService -or $createdPostgresData) -and (Test-Path -LiteralPath $postgresData) -and -not (Get-Service -Name $serviceName -ErrorAction SilentlyContinue)) {
        Move-IncompletePostgresData
      }
      Remove-Item -LiteralPath $runtimeEnvPath, $migrationEnvPath, $initialInstallationPath, $setupCompletePath -Force -ErrorAction SilentlyContinue
      if ($createdApiPortFile) { Remove-Item -LiteralPath $apiPortPath -Force -ErrorAction SilentlyContinue }
      if ($createdApiRunner) { Remove-Item -LiteralPath (Join-Path $dataRoot 'start-api.ps1') -Force -ErrorAction SilentlyContinue }
      Remove-Item -LiteralPath (Join-Path $dataRoot 'initdb-password.tmp'), (Join-Path $dataRoot 'bootstrap-database.tmp.sql') -Force -ErrorAction SilentlyContinue
      Remove-Item Env:\DEFAULT_ADMIN_PASSWORD -ErrorAction SilentlyContinue
      Write-InstallLog 'Incomplete first-run database setup was rolled back; installer files and logs were retained.'
    } catch {
      Write-InstallLog 'ERROR The incomplete first-run setup could not be fully rolled back.'
    }
  }
  if (Test-Path -LiteralPath $logDirectory) {
    Write-InstallLog "ERROR $message"
    $supportReport = Join-Path $logDirectory 'installer-error.txt'
    try {
      $reportLines = @(
        'GymFlow Reception - falha na instalação'
        "Data UTC: $([DateTime]::UtcNow.ToString('o'))"
        "Detalhe: $message"
        'Últimas linhas do registo técnico (credenciais ocultadas):'
      )
      $reportLines += @(Get-Content -LiteralPath $logPath -Tail 60 | ForEach-Object {
        Protect-LogMessage ([string]$_)
      })
      if (Test-Path -LiteralPath $supportReport) {
        & takeown.exe /F $supportReport | Out-Null
        & icacls.exe $supportReport /grant:r '*S-1-5-32-544:F' | Out-Null
      }
      Remove-Item -LiteralPath $supportReport -Force -ErrorAction SilentlyContinue
      [IO.File]::WriteAllLines($supportReport, $reportLines, [Text.UTF8Encoding]::new($true))
      & icacls.exe $supportReport /inheritance:r /grant:r '*S-1-5-18:R' '*S-1-5-32-544:R' '*S-1-5-32-545:R' | Out-Null
      if ($LASTEXITCODE -ne 0) { throw 'Não foi possível permitir a leitura do relatório de diagnóstico.' }
    } catch {
      Write-InstallLog "WARNING Could not create a readable support report: $(Protect-LogMessage $_.Exception.Message)"
      $supportReport = $logPath
    }
  } else {
    $supportReport = $logPath
  }
  [void][Windows.Forms.MessageBox]::Show("A configuração do GymFlow falhou.`r`n`r`n$message`r`n`r`nRelatório de diagnóstico: $supportReport`r`nContacte o suporte com este detalhe.", 'Erro na instalação')
  exit 1
}
finally {
  Close-InstallProgress
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:\DEFAULT_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:\MIGRATION_DATABASE_URL -ErrorAction SilentlyContinue
}
