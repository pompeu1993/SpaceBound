@echo off
chcp 65001 >nul
echo ====================================================================
echo  Starbound Online - Liberar Portas 8080 e 8443 no Firewall Windows
echo ====================================================================
echo.

net session >nul 2>&1
if %errorLevel% neq 0 (
  echo Solicitando permissao de Administrador para liberar o Firewall...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo Removendo regras antigas (se existirem)...
netsh advfirewall firewall delete rule name="Starbound Online Web (HTTP 8080)" >nul 2>&1
netsh advfirewall firewall delete rule name="Starbound Online Web (HTTPS 8443)" >nul 2>&1

echo Liberando porta TCP 8080 (HTTP) e TCP 8443 (HTTPS) para acesso do celular...
netsh advfirewall firewall add rule name="Starbound Online Web (HTTP 8080)" dir=in action=allow protocol=TCP localport=8080 profile=any
netsh advfirewall firewall add rule name="Starbound Online Web (HTTPS 8443)" dir=in action=allow protocol=TCP localport=8443 profile=any

echo.
echo [OK] Portas 8080 e 8443 liberadas no Firewall do Windows!
echo Agora abra no celular (mesmo Wi-Fi):
echo    https://192.168.0.73:8443
echo.
pause
