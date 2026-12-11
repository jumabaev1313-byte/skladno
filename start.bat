@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Перед запуском выпустите НОВЫЙ токен: в Telegram откройте @BotFather, отправьте /revoke, выберите бота.
set /p TOKEN=Вставьте новый токен и нажмите Enter: 
node setup-env.js "%TOKEN%"
if errorlevel 1 pause & exit /b 1
call npx prisma db push
start "Сайт" cmd /k npm run dev
start "Бот" cmd /k npm run bot
echo Сайт: http://localhost:3000 . Окна "Сайт" и "Бот" не закрывайте.
pause
