import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('installer port selection skips occupied ports and fails when none are free', { skip: process.platform !== 'win32' }, () => {
  const script = fileURLToPath(new URL('../scripts/bootstrap-reception.ps1', import.meta.url));
  const command = `
    $tokens = $null; $errors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($env:GYMFLOW_TEST_SCRIPT, [ref]$tokens, [ref]$errors)
    if ($errors.Count) { throw ($errors | Out-String) }
    foreach ($name in @('Test-PortAvailable', 'Find-AvailablePort')) {
      $function = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true)
      if (-not $function) { throw "Missing function $name" }
      Invoke-Expression $function.Extent.Text
    }
    $occupied = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Any, 0)
    $available = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Any, 0)
    try {
      $occupied.Start()
      $available.Start()
      $occupiedPort = $occupied.LocalEndpoint.Port
      $availablePort = $available.LocalEndpoint.Port
      $available.Stop()
      if (Test-PortAvailable $occupiedPort) { throw 'Occupied port was reported free' }
      if (-not (Test-PortAvailable $availablePort)) { throw 'Free port was reported occupied' }
      if ((Find-AvailablePort @($occupiedPort, $availablePort)) -ne $availablePort) { throw 'Failed to select free port' }
      $failed = $false
      try { Find-AvailablePort @($occupiedPort) } catch { $failed = $true }
      if (-not $failed) { throw 'Expected failure when all ports are occupied' }
    } finally { $occupied.Stop(); $available.Stop() }
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    env: { ...process.env, GYMFLOW_TEST_SCRIPT: script },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
