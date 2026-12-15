@echo off
chcp 65001 >nul
title 剑影无双 · 局域网双人对弈服务器
cd /d "%~dp0"
echo 正在启动 剑影无双 局域网双人对弈服务器 (端口 3600)...
echo.
start "" "http://localhost:3600"
node server.js 3600
pause
