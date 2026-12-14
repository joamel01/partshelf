@echo off
echo Anyone on this network can view, change or erase your inventory.
echo Use this mode on a trusted private network only.
choice /m "Enable network access for this session"
if errorlevel 2 exit /b
call "%~dp0Start.bat" --lan
