# Скрипт для запуска Apache и открытия проекта в браузере

# Убедитесь, что Apache установлен и доступен в PATH
$apachePath = "C:\Apache24\bin\httpd.exe"  # Укажите путь к Apache, если он установлен в другом месте

if (-Not (Test-Path $apachePath)) {
    Write-Host "Apache не найден. Убедитесь, что Apache установлен и путь указан правильно." -ForegroundColor Red
    exit 1
}

# Путь к конфигурационному файлу Apache
$configPath = "d:/Разработка/UB/urantia-book-explorer/tools/httpd.conf"

if (-Not (Test-Path $configPath)) {
    Write-Host "Файл конфигурации Apache не найден: $configPath" -ForegroundColor Red
    exit 1
}

# Запуск Apache с указанным конфигурационным файлом
Start-Process -FilePath $apachePath -ArgumentList "-f $configPath" -NoNewWindow

# Ожидание запуска сервера
Start-Sleep -Seconds 3

# Открытие проекта в браузере
Start-Process "http://localhost:8000"

Write-Host "Проект запущен. Откройте http://localhost:8000 в браузере, если страница не открылась автоматически." -ForegroundColor Green