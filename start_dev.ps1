Write-Host "Starting NexusTwin AI Full-Stack Platform..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\backend'; npm start"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\frontend'; npm run dev"
Write-Host "Backend: http://localhost:5000 | Frontend: http://localhost:5173" -ForegroundColor Green
