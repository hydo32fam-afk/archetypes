Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = dir

' Start local server completely hidden using py (0 = hidden, False = don't wait)
WshShell.Run "cmd /c py server.py", 0, False
WScript.Sleep 1200

edgeX86 = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
edgeX64 = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
chromeX64 = "C:\Program Files\Google\Chrome\Application\chrome.exe"
url = "http://127.0.0.1:8765"
flags = " --app=""" & url & """ --window-size=1600,820 --autoplay-policy=no-user-gesture-required"

If fso.FileExists(edgeX86) Then
  WshShell.Run """" & edgeX86 & """" & flags, 1, False
ElseIf fso.FileExists(edgeX64) Then
  WshShell.Run """" & edgeX64 & """" & flags, 1, False
ElseIf fso.FileExists(chromeX64) Then
  WshShell.Run """" & chromeX64 & """" & flags, 1, False
Else
  WshShell.Run url, 1, False
End If
