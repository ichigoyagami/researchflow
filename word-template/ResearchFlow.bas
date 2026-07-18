Option Explicit

#If VBA7 Then
    Private Declare PtrSafe Sub Sleep Lib "kernel32" (ByVal milliseconds As LongPtr)
#Else
    Private Declare Sub Sleep Lib "kernel32" (ByVal milliseconds As Long)
#End If

Private Const CitationPrefix As String = "ResearchFlow.Citation:"
Private Const CitationVariablePrefix As String = "ResearchFlowCitation_"
Private Const BibliographyTag As String = "ResearchFlow.Bibliography"
Private Const StyleVariable As String = "ResearchFlowStyle"
Private VerifiedConnectorUrl As String
Private VerifiedConnectorToken As String
Private CitationCommandRunning As Boolean

Private Function ReadConnectorValue(ByVal key As String) As String
    Dim fso As Object, stream As Object, json As String
    Dim marker As String, p As Long, q As Long
    Set fso = CreateObject("Scripting.FileSystemObject")
    Set stream = fso.OpenTextFile(Environ$("APPDATA") & "\ResearchFlow\connector.json", 1, False)
    json = stream.ReadAll
    stream.Close
    marker = Chr$(34) & key & Chr$(34) & ":" & Chr$(34)
    p = InStr(1, json, marker, vbTextCompare)
    If p = 0 Then Err.Raise vbObjectError + 100, , "ResearchFlow connector is invalid."
    p = p + Len(marker)
    q = InStr(p, json, Chr$(34))
    If q = 0 Then Err.Raise vbObjectError + 101, , "ResearchFlow connector is invalid."
    ReadConnectorValue = Mid$(json, p, q - p)
End Function

Private Function ElapsedSeconds(ByVal started As Single) As Single
    If Timer >= started Then
        ElapsedSeconds = Timer - started
    Else
        ElapsedSeconds = (86400 - started) + Timer
    End If
End Function

Private Function ConnectorReady() As Boolean
    On Error GoTo NotReady
    ConnectorReady = (ReadConnectorValue("url") <> "" And ReadConnectorValue("token") <> "")
    Exit Function
NotReady:
    ConnectorReady = False
End Function

Private Function FileExists(ByVal filePath As String) As Boolean
    On Error Resume Next
    FileExists = (filePath <> "" And CreateObject("Scripting.FileSystemObject").FileExists(filePath))
    On Error GoTo 0
End Function

Private Function InstalledExecutable() As String
    Dim shell As Object, fso As Object, stream As Object
    Dim candidate As String, descriptor As String
    Set shell = CreateObject("WScript.Shell")

    On Error Resume Next
    candidate = shell.RegRead("HKCU\Software\ResearchFlow\InstallPath")
    On Error GoTo 0
    If FileExists(candidate) Then
        InstalledExecutable = candidate
        Exit Function
    End If

    descriptor = Environ$("APPDATA") & "\ResearchFlow\install-location.txt"
    If FileExists(descriptor) Then
        On Error Resume Next
        Set fso = CreateObject("Scripting.FileSystemObject")
        Set stream = fso.OpenTextFile(descriptor, 1, False, -1)
        candidate = Trim$(stream.ReadAll)
        stream.Close
        On Error GoTo 0
        If FileExists(candidate) Then
            InstalledExecutable = candidate
            Exit Function
        End If
    End If

    candidate = Environ$("LOCALAPPDATA") & "\Programs\ResearchFlow\ResearchFlow.exe"
    If FileExists(candidate) Then
        InstalledExecutable = candidate
        Exit Function
    End If
    candidate = Environ$("LOCALAPPDATA") & "\Programs\researchflow\ResearchFlow.exe"
    If FileExists(candidate) Then
        InstalledExecutable = candidate
        Exit Function
    End If
    candidate = Environ$("LOCALAPPDATA") & "\ResearchFlow\ResearchFlow.exe"
    If FileExists(candidate) Then
        InstalledExecutable = candidate
        Exit Function
    End If
    candidate = Environ$("ProgramFiles") & "\ResearchFlow\ResearchFlow.exe"
    If FileExists(candidate) Then
        InstalledExecutable = candidate
        Exit Function
    End If
    candidate = Environ$("ProgramFiles(x86)") & "\ResearchFlow\ResearchFlow.exe"
    If FileExists(candidate) Then InstalledExecutable = candidate
End Function

Private Function StartResearchFlow() As Boolean
    Dim executable As String
    executable = InstalledExecutable()
    If executable = "" Then
        MsgBox "The ResearchFlow desktop application was not found." & vbCrLf & vbCrLf & _
            "Close Word and reinstall the latest ResearchFlow setup, then try again.", _
            vbExclamation, "ResearchFlow"
        Exit Function
    End If

    On Error GoTo StartFailed
    CreateObject("WScript.Shell").Run Chr$(34) & executable & Chr$(34), 1, False
    StartResearchFlow = True
    Exit Function
StartFailed:
    MsgBox "ResearchFlow could not be started." & vbCrLf & Err.Description, vbExclamation, "ResearchFlow"
End Function

Private Function ConnectorResponding() As Boolean
    On Error GoTo NotResponding
    If Not ConnectorReady() Then Exit Function

    Dim http As Object, baseUrl As String, token As String
    baseUrl = ReadConnectorValue("url")
    token = ReadConnectorValue("token")
    Set http = CreateObject("WinHttp.WinHttpRequest.5.1")
    http.SetTimeouts 1000, 1000, 1500, 1500
    http.Open "GET", baseUrl & "/api/word/ping", False
    http.SetRequestHeader "X-ResearchFlow-Token", token
    http.SetRequestHeader "Connection", "close"
    http.Send
    If http.Status = 200 And Trim$(http.ResponseText) = "OK" Then
        VerifiedConnectorUrl = baseUrl
        VerifiedConnectorToken = token
        ConnectorResponding = True
    End If
    Exit Function
NotResponding:
    ConnectorResponding = False
End Function

Private Function EnsureConnector() As Boolean
    On Error Resume Next
    If ConnectorReady() Then
        If ReadConnectorValue("url") = VerifiedConnectorUrl And ReadConnectorValue("token") = VerifiedConnectorToken Then
            EnsureConnector = True
            Exit Function
        End If
    End If
    On Error GoTo 0

    If ConnectorResponding() Then
        EnsureConnector = True
        Exit Function
    End If

    If Not StartResearchFlow() Then Exit Function

    Dim started As Single
    started = Timer
    Do While ElapsedSeconds(started) < 30
        DoEvents
        Sleep 250
        If ConnectorResponding() Then
            EnsureConnector = True
            Exit Function
        End If
    Loop

    MsgBox "ResearchFlow started but its Word connector did not become ready." & vbCrLf & vbCrLf & _
        "Open ResearchFlow from the Start menu, wait for your library to appear, and try again.", _
        vbExclamation, "ResearchFlow"
    EnsureConnector = False
End Function

Private Function RFRequest(ByVal method As String, ByVal route As String, Optional ByVal body As String = "") As String
    On Error GoTo RequestFailed
    If Not EnsureConnector() Then Exit Function

    Dim http As Object, baseUrl As String, token As String
    baseUrl = ReadConnectorValue("url")
    token = ReadConnectorValue("token")
    Set http = CreateObject("WinHttp.WinHttpRequest.5.1")
    http.SetTimeouts 2000, 2000, 3000, 10000
    http.Open method, baseUrl & route, False
    http.SetRequestHeader "X-ResearchFlow-Token", token
    http.SetRequestHeader "Content-Type", "text/plain; charset=utf-8"
    http.SetRequestHeader "Connection", "close"
    http.Send body
    If http.Status < 200 Or http.Status >= 300 Then
        Err.Raise vbObjectError + 102, , http.ResponseText
    End If
    RFRequest = http.ResponseText
    Exit Function
RequestFailed:
    VerifiedConnectorUrl = ""
    VerifiedConnectorToken = ""
    MsgBox "ResearchFlow could not complete the Word request." & vbCrLf & Err.Description, vbExclamation, "ResearchFlow"
    RFRequest = ""
End Function

Private Function FocusResearchFlow() As Boolean
    Dim response As String
    response = RFRequest("POST", "/api/word/focus")
    If response = "" Then Exit Function
    FocusResearchFlow = ActivateResearchFlowWindow()
End Function

Private Function ActivateResearchFlowWindow() As Boolean
    Dim shell As Object, taskId As Long, started As Single
    On Error GoTo TryWindowTitle
    taskId = CLng(ReadConnectorValue("pid"))
    Set shell = CreateObject("WScript.Shell")
    started = Timer
    Do While ElapsedSeconds(started) < 3
        If shell.AppActivate(taskId) Then
            ActivateResearchFlowWindow = True
            Exit Function
        End If
        DoEvents
        Sleep 150
    Loop

TryWindowTitle:
    On Error Resume Next
    If shell Is Nothing Then Set shell = CreateObject("WScript.Shell")
    started = Timer
    Do While ElapsedSeconds(started) < 3
        If shell.AppActivate("ResearchFlow") Then
            ActivateResearchFlowWindow = True
            Exit Function
        End If
        DoEvents
        Sleep 150
    Loop
    On Error GoTo 0

    MsgBox "The citation picker is open in ResearchFlow but Windows kept it behind Word." & vbCrLf & vbCrLf & _
        "Select ResearchFlow from the taskbar, then choose references from your library.", _
        vbInformation, "ResearchFlow"
    ActivateResearchFlowWindow = True
End Function

Private Function Normalized(ByVal value As String) As String
    Normalized = Replace(Replace(value, vbCrLf, vbLf), vbCr, vbLf)
End Function

Private Function ItemField(ByRef fields() As String, ByVal index As Long) As String
    If index <= UBound(fields) Then ItemField = fields(index) Else ItemField = ""
End Function

Private Function GetDocumentStyle() As String
    On Error Resume Next
    GetDocumentStyle = ActiveDocument.Variables(StyleVariable).Value
    On Error GoTo 0
    Select Case GetDocumentStyle
        Case "Harvard", "APA 7th", "IEEE", "MLA 9th"
        Case Else: GetDocumentStyle = "Harvard"
    End Select
End Function

Private Sub SetDocumentStyle(ByVal style As String)
    On Error Resume Next
    ActiveDocument.Variables(StyleVariable).Delete
    On Error GoTo 0
    ActiveDocument.Variables.Add Name:=StyleVariable, Value:=style
End Sub

Private Function CitationKey(ByVal citation As ContentControl) As String
    CitationKey = Mid$(citation.Tag, Len(CitationPrefix) + 1)
End Function

Private Function CitationVariableName(ByVal key As String) As String
    CitationVariableName = CitationVariablePrefix & key
End Function

Private Function HasStoredCitation(ByVal citation As ContentControl) As Boolean
    On Error GoTo Missing
    HasStoredCitation = (ActiveDocument.Variables(CitationVariableName(CitationKey(citation))).Value <> "")
    Exit Function
Missing:
    HasStoredCitation = False
End Function

Private Function NewCitationKey() As String
    Randomize
    NewCitationKey = Format$(Now, "yyyymmddhhnnss") & Right$("000000" & Hex$(CLng(Rnd() * 16777215)), 6)
End Function

Private Function LegacyCitationData(ByVal citation As ContentControl) As String
    Dim sourceId As String, style As String, locator As String, parts() As String
    sourceId = CitationKey(citation)
    style = GetDocumentStyle()
    locator = ""
    parts = Split(citation.Title, "|")
    If UBound(parts) >= 1 Then style = parts(1)
    If UBound(parts) >= 2 Then locator = parts(2)
    LegacyCitationData = style & vbLf & sourceId & vbTab & locator & vbTab & vbTab
End Function

Private Function LoadCitationData(ByVal citation As ContentControl) As String
    On Error Resume Next
    LoadCitationData = ActiveDocument.Variables(CitationVariableName(CitationKey(citation))).Value
    On Error GoTo 0
    If LoadCitationData = "" Then LoadCitationData = LegacyCitationData(citation)
End Function

Private Function CitationDataWithDocumentStyle(ByVal data As String) As String
    Dim lines() As String, output As String, i As Long
    lines = Split(Normalized(data), vbLf)
    output = GetDocumentStyle()
    For i = 1 To UBound(lines)
        output = output & vbLf & lines(i)
    Next i
    CitationDataWithDocumentStyle = output
End Function

Private Sub SaveCitationData(ByVal citation As ContentControl, ByVal data As String)
    Dim name As String
    name = CitationVariableName(CitationKey(citation))
    On Error Resume Next
    ActiveDocument.Variables(name).Delete
    On Error GoTo 0
    ActiveDocument.Variables.Add Name:=name, Value:=Normalized(data)
End Sub

Private Function SelectedCitationControl() As ContentControl
    Dim citation As ContentControl
    For Each citation In ActiveDocument.ContentControls
        If Left$(citation.Tag, Len(CitationPrefix)) = CitationPrefix Then
            If Selection.Start >= citation.Range.Start And Selection.Start <= citation.Range.End Then
                Set SelectedCitationControl = citation
                Exit Function
            End If
        End If
    Next citation
End Function

Private Function WaitForPicker(ByVal sessionId As String) As String
    Dim started As Single, response As String
    Application.StatusBar = "ResearchFlow: choose references in the library window. Press Cancel there to return to Word."
    started = Timer
    Do While ElapsedSeconds(started) < 900
        DoEvents
        response = Normalized(RFRequest("GET", "/api/word/vba/picker/result/" & sessionId))
        If response = "" Then GoTo PickerFinished
        If response = "CANCELLED" Then GoTo PickerFinished
        If Left$(response, 8) = "COMPLETE" Then
            WaitForPicker = Mid$(response, 10)
            GoTo PickerFinished
        End If
        Sleep 500
    Loop
    MsgBox "The citation picker timed out. Try Add/Edit Citation again.", vbExclamation, "ResearchFlow"
PickerFinished:
    Application.StatusBar = False
End Function

Private Sub AddIdsToOrder(ByVal data As String, ByVal order As Object)
    Dim lines() As String, fields() As String, i As Long, sourceId As String
    lines = Split(Normalized(data), vbLf)
    For i = 1 To UBound(lines)
        If Trim$(lines(i)) <> "" Then
            fields = Split(lines(i), vbTab)
            sourceId = ItemField(fields, 0)
            If sourceId <> "" And Not order.Exists(sourceId) Then order.Add sourceId, order.Count + 1
        End If
    Next i
End Sub

Private Function DocumentCitationOrder() As Object
    Dim order As Object, citation As ContentControl
    Set order = CreateObject("Scripting.Dictionary")
    For Each citation In ActiveDocument.ContentControls
        If Left$(citation.Tag, Len(CitationPrefix)) = CitationPrefix Then
            AddIdsToOrder LoadCitationData(citation), order
        End If
    Next citation
    Set DocumentCitationOrder = order
End Function

Private Function NumberedCitationData(ByVal data As String, ByVal order As Object) As String
    Dim lines() As String, fields() As String, output As String
    Dim i As Long, sourceId As String
    lines = Split(Normalized(data), vbLf)
    output = GetDocumentStyle()
    For i = 1 To UBound(lines)
        If Trim$(lines(i)) <> "" Then
            fields = Split(lines(i), vbTab)
            sourceId = ItemField(fields, 0)
            If sourceId <> "" Then
                If Not order.Exists(sourceId) Then order.Add sourceId, order.Count + 1
                output = output & vbLf & sourceId & vbTab & ItemField(fields, 1) & vbTab & ItemField(fields, 2) & vbTab & ItemField(fields, 3) & vbTab & CStr(order(sourceId))
            End If
        End If
    Next i
    NumberedCitationData = output
End Function

Private Function RenderCitation(ByVal data As String, ByVal order As Object) As String
    RenderCitation = RFRequest("POST", "/api/word/vba/citation-set", NumberedCitationData(data, order))
End Function

Public Sub RFAddEditCitation(control As IRibbonControl)
    Dim citation As ContentControl, seed As String, sessionId As String
    Dim resultData As String, rendered As String, key As String, resultLines() As String
    Dim target As Range, order As Object, ackResponse As String, failureText As String

    If CitationCommandRunning Then
        If MsgBox("A ResearchFlow citation request is already open." & vbCrLf & vbCrLf & _
            "Cancel the stuck request? After it closes, click Add/Edit Citation again.", _
            vbQuestion + vbYesNo, "ResearchFlow") = vbYes Then
            RFRequest "POST", "/api/word/vba/picker/cancel-active", "RESET"
        End If
        Exit Sub
    End If
    CitationCommandRunning = True
    On Error GoTo CitationFailed

    Set citation = SelectedCitationControl()
    If citation Is Nothing Then
        seed = GetDocumentStyle()
    Else
        seed = CitationDataWithDocumentStyle(LoadCitationData(citation))
    End If

    Application.StatusBar = "ResearchFlow: connecting to your library..."
    sessionId = RFRequest("POST", "/api/word/vba/picker/start", seed)
    If sessionId = "" Then
        GoTo CitationFinished
    End If
    resultData = WaitForPicker(sessionId)
    If resultData = "" Then GoTo CitationFinished

    resultLines = Split(Normalized(resultData), vbLf)
    SetDocumentStyle resultLines(0)
    Set order = DocumentCitationOrder()
    rendered = RenderCitation(resultData, order)
    If rendered = "" Then GoTo CitationFinished

    If citation Is Nothing Then
        key = NewCitationKey()
        Set target = Selection.Range
        target.Text = rendered
        Set citation = ActiveDocument.ContentControls.Add(wdContentControlRichText, target)
        citation.Tag = CitationPrefix & key
    Else
        If HasStoredCitation(citation) Then
            key = CitationKey(citation)
        Else
            key = NewCitationKey()
            citation.Tag = CitationPrefix & key
        End If
        citation.LockContents = False
        citation.Range.Text = rendered
    End If
    citation.Title = "ResearchFlow Citation"
    citation.Appearance = wdContentControlBoundingBox
    SaveCitationData citation, resultData
    ackResponse = RFRequest("POST", "/api/word/vba/picker/ack/" & sessionId, "OK")
    GoTo CitationFinished

CitationFailed:
    failureText = Err.Description
    If sessionId <> "" And resultData <> "" Then
        On Error Resume Next
        ackResponse = RFRequest("POST", "/api/word/vba/picker/ack/" & sessionId, "ERROR")
        On Error GoTo 0
    ElseIf sessionId <> "" Then
        On Error Resume Next
        ackResponse = RFRequest("POST", "/api/word/vba/picker/cancel/" & sessionId, "ERROR")
        On Error GoTo 0
    End If
    MsgBox "Word could not finish the ResearchFlow citation." & vbCrLf & failureText, _
        vbExclamation, "ResearchFlow"
CitationFinished:
    If sessionId <> "" And resultData = "" Then
        On Error Resume Next
        ackResponse = RFRequest("POST", "/api/word/vba/picker/cancel/" & sessionId, "CANCEL")
        On Error GoTo 0
    End If
    CitationCommandRunning = False
    Application.StatusBar = False
End Sub

Public Sub RFAddCitation(control As IRibbonControl)
    RFAddEditCitation control
End Sub

Private Function BibliographyData() As String
    Dim seen As Object, citation As ContentControl, lines() As String, fields() As String
    Dim data As String, output As String, i As Long, sourceId As String
    Set seen = CreateObject("Scripting.Dictionary")
    output = GetDocumentStyle()
    For Each citation In ActiveDocument.ContentControls
        If Left$(citation.Tag, Len(CitationPrefix)) = CitationPrefix Then
            data = LoadCitationData(citation)
            lines = Split(Normalized(data), vbLf)
            For i = 1 To UBound(lines)
                If Trim$(lines(i)) <> "" Then
                    fields = Split(lines(i), vbTab)
                    sourceId = ItemField(fields, 0)
                    If sourceId <> "" And Not seen.Exists(sourceId) Then
                        seen.Add sourceId, True
                        output = output & vbLf & sourceId & vbTab & vbTab & vbTab
                    End If
                End If
            Next i
        End If
    Next citation
    BibliographyData = output
End Function

Private Sub UpdateBibliography(ByVal insertIfMissing As Boolean)
    Dim bibliography As ContentControl, candidate As ContentControl
    Dim text As String, target As Range
    For Each candidate In ActiveDocument.ContentControls
        If candidate.Tag = BibliographyTag Then
            Set bibliography = candidate
            Exit For
        End If
    Next candidate

    text = RFRequest("POST", "/api/word/vba/bibliography-set", BibliographyData())
    If text = "" Then text = "No ResearchFlow citations are used in this document."

    If bibliography Is Nothing Then
        If Not insertIfMissing Then Exit Sub
        Set target = Selection.Range
        target.Text = text
        Set bibliography = ActiveDocument.ContentControls.Add(wdContentControlRichText, target)
        bibliography.Tag = BibliographyTag
        bibliography.Title = "ResearchFlow Bibliography"
        bibliography.Appearance = wdContentControlBoundingBox
    Else
        bibliography.LockContents = False
        bibliography.Range.Text = text
    End If
End Sub

Public Sub RFAddEditBibliography(control As IRibbonControl)
    UpdateBibliography True
End Sub

Public Sub RFBibliography(control As IRibbonControl)
    RFAddEditBibliography control
End Sub

Public Sub RFRefresh(control As IRibbonControl)
    Dim order As Object, citation As ContentControl, rendered As String
    Set order = DocumentCitationOrder()
    For Each citation In ActiveDocument.ContentControls
        If Left$(citation.Tag, Len(CitationPrefix)) = CitationPrefix Then
            rendered = RenderCitation(LoadCitationData(citation), order)
            If rendered <> "" Then
                citation.LockContents = False
                citation.Range.Text = rendered
            End If
        End If
    Next citation
    UpdateBibliography False
End Sub

Public Sub RFDocumentPreferences(control As IRibbonControl)
    Dim requested As String, style As String
    requested = InputBox("Choose Harvard, APA 7th, IEEE, or MLA 9th:", "ResearchFlow Document Preferences", GetDocumentStyle())
    If requested = "" Then Exit Sub
    Select Case LCase$(Trim$(requested))
        Case "harvard": style = "Harvard"
        Case "apa", "apa 7", "apa 7th": style = "APA 7th"
        Case "ieee": style = "IEEE"
        Case "mla", "mla 9", "mla 9th": style = "MLA 9th"
        Case Else
            MsgBox "Choose Harvard, APA 7th, IEEE, or MLA 9th.", vbInformation, "ResearchFlow"
            Exit Sub
    End Select
    SetDocumentStyle style
    RFRefresh control
End Sub

Public Sub RFAddAnnotation(control As IRibbonControl)
    On Error GoTo AnnotationFailed
    Dim annotation As String
    If Selection.Range.Start = Selection.Range.End Then
        MsgBox "Select the text you want to annotate first.", vbInformation, "ResearchFlow"
        Exit Sub
    End If
    annotation = InputBox("Annotation for the selected text:", "ResearchFlow - Add Annotation")
    If annotation = "" Then Exit Sub
    ActiveDocument.Comments.Add Range:=Selection.Range, Text:=annotation
    Exit Sub
AnnotationFailed:
    MsgBox "Word could not add the annotation." & vbCrLf & Err.Description, vbExclamation, "ResearchFlow"
End Sub

Public Sub RFAddNote(control As IRibbonControl)
    On Error GoTo NoteFailed
    Dim noteText As String, target As Range
    noteText = InputBox("Footnote text:", "ResearchFlow - Add Note")
    If noteText = "" Then Exit Sub
    Set target = Selection.Range
    target.Collapse wdCollapseEnd
    ActiveDocument.Footnotes.Add Range:=target, Text:=noteText
    Exit Sub
NoteFailed:
    MsgBox "Word could not add the note." & vbCrLf & Err.Description, vbExclamation, "ResearchFlow"
End Sub

Public Sub RFUnlinkCitations(control As IRibbonControl)
    Dim citationCount As Long, i As Long, candidate As ContentControl
    For Each candidate In ActiveDocument.ContentControls
        If Left$(candidate.Tag, Len(CitationPrefix)) = CitationPrefix Or candidate.Tag = BibliographyTag Then citationCount = citationCount + 1
    Next candidate
    If citationCount = 0 Then
        MsgBox "This document has no live ResearchFlow citations.", vbInformation, "ResearchFlow"
        Exit Sub
    End If
    If MsgBox("Convert all ResearchFlow citations and bibliographies to plain text? This cannot be undone.", vbExclamation + vbOKCancel, "Unlink ResearchFlow Citations") <> vbOK Then Exit Sub

    For i = ActiveDocument.ContentControls.Count To 1 Step -1
        Set candidate = ActiveDocument.ContentControls(i)
        If Left$(candidate.Tag, Len(CitationPrefix)) = CitationPrefix Or candidate.Tag = BibliographyTag Then candidate.Delete False
    Next i
    For i = ActiveDocument.Variables.Count To 1 Step -1
        If Left$(ActiveDocument.Variables(i).Name, Len(CitationVariablePrefix)) = CitationVariablePrefix Then ActiveDocument.Variables(i).Delete
    Next i
    MsgBox "ResearchFlow citations are now plain text.", vbInformation, "ResearchFlow"
End Sub

Public Sub RFOpenApp(control As IRibbonControl)
    If Not FocusResearchFlow() Then Exit Sub
End Sub
