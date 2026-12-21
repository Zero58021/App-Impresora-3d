Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
rootDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = fso.BuildPath(rootDir, "pc-widget\KobraS1Widget.exe")
If fso.FileExists(exePath) Then
  shell.Run Chr(34) & exePath & Chr(34), 1, False
Else
  MsgBox "No se encontro pc-widget\KobraS1Widget.exe", vbExclamation, "Kobra S1 Widget"
End If
