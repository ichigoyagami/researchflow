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
    If GetDocumentStyle = "Harvard" Then GetDocumentStyle = "Generic Harvard"
    Select Case GetDocumentStyle
        Case "Cite Them Right Harvard", "Institution Harvard", "Generic Harvard", "APA 7th", "IEEE", "MLA 9th"
        Case Else: GetDocumentStyle = "Cite Them Right Harvard"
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

Private Function CitationIdentityKey(ByRef fields() As String) As String
    CitationIdentityKey = LCase$(Trim$(ItemField(fields, 4)))
    If CitationIdentityKey = "" Then CitationIdentityKey = "local:" & Trim$(ItemField(fields, 0))
End Function

Private Sub AddIdsToOrder(ByVal data As String, ByVal order As Object)
    Dim lines() As String, fields() As String, i As Long, sourceId As String, identityKey As String
    lines = Split(Normalized(data), vbLf)
    For i = 1 To UBound(lines)
        If Trim$(lines(i)) <> "" Then
            fields = Split(lines(i), vbTab)
            sourceId = ItemField(fields, 0)
            identityKey = CitationIdentityKey(fields)
            If sourceId <> "" And Not order.Exists(identityKey) Then order.Add identityKey, order.Count + 1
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
    Dim i As Long, sourceId As String, identityKey As String
    lines = Split(Normalized(data), vbLf)
    output = GetDocumentStyle()
    For i = 1 To UBound(lines)
        If Trim$(lines(i)) <> "" Then
            fields = Split(lines(i), vbTab)
            sourceId = ItemField(fields, 0)
            If sourceId <> "" Then
                identityKey = CitationIdentityKey(fields)
                If Not order.Exists(identityKey) Then order.Add identityKey, order.Count + 1
                output = output & vbLf & sourceId & vbTab & ItemField(fields, 1) & vbTab & ItemField(fields, 2) & vbTab & ItemField(fields, 3) & vbTab & CStr(order(identityKey)) & vbTab & ItemField(fields, 4) & vbTab & ItemField(fields, 5)
            End If
        End If
    Next i
    NumberedCitationData = output
End Function

Private Function RenderCitation(ByVal data As String, ByVal order As Object) As String
    RenderCitation = RFRequest("POST", "/api/word/vba/citation-set", _
        NumberedCitationData(data, order) & vbLf & "__RF_CONTEXT__" & vbLf & BibliographyData())
End Function

Private Function MaskedDocumentText() As String
    Dim documentRange As Range, candidate As ContentControl
    Dim output As String, offset As Long, length As Long
    Set documentRange = ActiveDocument.Content
    output = documentRange.Text
    For Each candidate In ActiveDocument.ContentControls
        If Left$(candidate.Tag, Len(CitationPrefix)) = CitationPrefix Or candidate.Tag = BibliographyTag Then
            offset = candidate.Range.Start - documentRange.Start + 1
            length = candidate.Range.End - candidate.Range.Start
            If offset >= 1 And length > 0 And offset + length - 1 <= Len(output) Then
                Mid$(output, offset, length) = String$(length, " ")
            End If
        End If
    Next candidate
    MaskedDocumentText = output
End Function

Private Function WaitForConversion(ByVal sessionId As String) As String
    Dim started As Single, response As String
    Application.StatusBar = "ResearchFlow: review tagged citation matches in the Find and Replace window."
    started = Timer
    Do While ElapsedSeconds(started) < 900
        DoEvents
        response = Normalized(RFRequest("GET", "/api/word/vba/conversion/result/" & sessionId))
        If response = "" Then GoTo ConversionFinished
        If response = "CANCELLED" Then GoTo ConversionFinished
        If Left$(response, 5) = "FOCUS" Then
            FocusConversionRange response
        ElseIf Left$(response, 8) = "COMPLETE" Then
            WaitForConversion = Mid$(response, 10)
            GoTo ConversionFinished
        End If
        Sleep 500
    Loop
    MsgBox "The citation Find and Replace review timed out. Scan the document again.", vbExclamation, "ResearchFlow"
ConversionFinished:
    Application.StatusBar = False
End Function

Private Sub FocusConversionRange(ByVal response As String)
    Dim lines() As String, relativeStart As Long, relativeEnd As Long
    Dim expectedText As String, target As Range
    On Error GoTo FocusFailed
    lines = Split(Normalized(response), vbLf)
    If UBound(lines) < 3 Then Exit Sub
    relativeStart = CLng(lines(1))
    relativeEnd = CLng(lines(2))
    expectedText = lines(3)
    Set target = ActiveDocument.Range(ActiveDocument.Content.Start + relativeStart, _
        ActiveDocument.Content.Start + relativeEnd)
    If Trim$(target.Text) <> Trim$(expectedText) Then
        Application.StatusBar = "ResearchFlow: that citation changed after scanning; scan again before replacing it."
        Exit Sub
    End If
    target.Select
    Application.Activate
    Application.StatusBar = "ResearchFlow: selected the detected citation. Return to the review window when ready."
    Exit Sub
FocusFailed:
    Application.StatusBar = "ResearchFlow: Word could not select that detected citation."
End Sub

Private Function RangeContainsResearchFlowControl(ByVal target As Range) As Boolean
    Dim candidate As ContentControl
    For Each candidate In ActiveDocument.ContentControls
        If Left$(candidate.Tag, Len(CitationPrefix)) = CitationPrefix Or candidate.Tag = BibliographyTag Then
            If target.Start < candidate.Range.End And target.End > candidate.Range.Start Then
                RangeContainsResearchFlowControl = True
                Exit Function
            End If
        End If
    Next candidate
End Function

Private Function InsertConvertedCitation(ByVal relativeStart As Long, ByVal relativeEnd As Long, _
    ByVal expectedText As String, ByVal citationData As String, ByVal order As Object) As Boolean
    Dim target As Range, rendered As String, citation As ContentControl, key As String
    Set target = ActiveDocument.Range(ActiveDocument.Content.Start + relativeStart, _
        ActiveDocument.Content.Start + relativeEnd)
    If RangeContainsResearchFlowControl(target) Then Exit Function
    If Trim$(target.Text) <> Trim$(expectedText) Then Exit Function
    rendered = RenderCitation(citationData, order)
    If rendered = "" Then Exit Function
    target.Text = rendered
    target.End = target.Start + Len(rendered)
    key = NewCitationKey()
    Set citation = ActiveDocument.ContentControls.Add(wdContentControlRichText, target)
    citation.Tag = CitationPrefix & key
    citation.Title = "ResearchFlow Citation"
    citation.Appearance = wdContentControlBoundingBox
    SaveCitationData citation, citationData
    AddIdsToOrder citationData, order
    InsertConvertedCitation = True
End Function

Private Sub ApplyConversionResult(ByVal resultData As String)
    Dim lines() As String, fields() As String, style As String, citationData As String
    Dim i As Long, relativeStart As Long, relativeEnd As Long, expectedText As String
    Dim converted As Long, skipped As Long, order As Object
    lines = Split(Normalized(resultData), vbLf)
    If UBound(lines) < 1 Then Exit Sub
    style = lines(0)
    SetDocumentStyle style
    Set order = DocumentCitationOrder()
    i = 1
    Do While i <= UBound(lines)
        If Trim$(lines(i)) = "" Then
            i = i + 1
        Else
            fields = Split(lines(i), vbTab)
            If ItemField(fields, 0) <> "C" Then
                i = i + 1
            Else
                relativeStart = CLng(ItemField(fields, 1))
                relativeEnd = CLng(ItemField(fields, 2))
                expectedText = ItemField(fields, 3)
                citationData = style
                i = i + 1
                Do While i <= UBound(lines)
                    fields = Split(lines(i), vbTab)
                    If ItemField(fields, 0) = "E" Then Exit Do
                    If ItemField(fields, 0) = "I" Then
                        citationData = citationData & vbLf & ItemField(fields, 1) & vbTab & _
                            ItemField(fields, 2) & vbTab & ItemField(fields, 3) & vbTab & _
                            ItemField(fields, 4) & vbTab & ItemField(fields, 5) & vbTab & _
                            ItemField(fields, 6)
                    End If
                    i = i + 1
                Loop
                If InsertConvertedCitation(relativeStart, relativeEnd, expectedText, citationData, order) Then
                    converted = converted + 1
                Else
                    skipped = skipped + 1
                End If
                i = i + 1
            End If
        End If
    Loop
    If converted > 0 Then RFRefresh Nothing
    MsgBox CStr(converted) & " citation" & IIf(converted = 1, " was", "s were") & _
        " replaced with live ResearchFlow citation" & IIf(converted = 1, ".", "s.") & _
        IIf(skipped > 0, vbCrLf & CStr(skipped) & " changed or protected citation(s) were skipped.", ""), _
        vbInformation, "ResearchFlow Citation Find and Replace"
End Sub

Public Sub RFConvertCitations(control As IRibbonControl)
    Dim sessionId As String, resultData As String, response As String, failureText As String
    Dim payload As String
    If CitationCommandRunning Then
        If MsgBox("A ResearchFlow Word request is already running." & vbCrLf & vbCrLf & _
            "Cancel the active request?", vbQuestion + vbYesNo, "ResearchFlow") = vbYes Then
            RFRequest "POST", "/api/word/vba/conversion/cancel-active", "RESET"
            RFRequest "POST", "/api/word/vba/picker/cancel-active", "RESET"
        End If
        Exit Sub
    End If
    CitationCommandRunning = True
    On Error GoTo ConversionFailed
    Application.StatusBar = "ResearchFlow: scanning this document for plain-text citations..."
    payload = GetDocumentStyle() & vbLf & MaskedDocumentText()
    sessionId = RFRequest("POST", "/api/word/vba/conversion/start", payload)
    If sessionId = "NONE" Then
        MsgBox "No plain-text author-year citations were found outside existing ResearchFlow fields.", _
            vbInformation, "ResearchFlow Citation Find and Replace"
        sessionId = ""
        GoTo ConversionDone
    End If
    If sessionId = "" Then GoTo ConversionDone
    resultData = WaitForConversion(sessionId)
    If resultData = "" Then GoTo ConversionDone
    ApplyConversionResult resultData
    response = RFRequest("POST", "/api/word/vba/conversion/ack/" & sessionId, "OK")
    GoTo ConversionDone

ConversionFailed:
    failureText = Err.Description
    If sessionId <> "" Then
        On Error Resume Next
        response = RFRequest("POST", "/api/word/vba/conversion/cancel/" & sessionId, "ERROR")
        On Error GoTo 0
    End If
    MsgBox "Word could not finish Citation Find and Replace." & vbCrLf & failureText, _
        vbExclamation, "ResearchFlow"
ConversionDone:
    If sessionId <> "" And resultData = "" Then
        On Error Resume Next
        response = RFRequest("POST", "/api/word/vba/conversion/cancel/" & sessionId, "CANCEL")
        On Error GoTo 0
    End If
    CitationCommandRunning = False
    Application.StatusBar = False
End Sub

Private Function EncodeUsageField(ByVal value As String) As String
    value = Replace(value, "%", "%25")
    value = Replace(value, vbTab, "%09")
    value = Replace(value, vbCr, "%0D")
    value = Replace(value, vbLf, "%0A")
    EncodeUsageField = value
End Function

Private Function DecodeUsageField(ByVal value As String) As String
    value = Replace(value, "%0D", vbCr)
    value = Replace(value, "%0A", vbLf)
    value = Replace(value, "%09", vbTab)
    value = Replace(value, "%25", "%")
    DecodeUsageField = value
End Function

Private Function ComparableUsageText(ByVal value As String) As String
    value = Replace(value, ChrW(160), " ")
    value = Replace(value, Chr$(7), "")
    value = Replace(value, vbCr, " ")
    value = Replace(value, vbLf, " ")
    value = Replace(value, vbTab, " ")
    Do While InStr(value, "  ") > 0
        value = Replace(value, "  ", " ")
    Loop
    ComparableUsageText = Trim$(value)
End Function

Private Function FindUsageCitation(ByVal citationKey As String, ByVal relativeStart As Long, _
    ByVal relativeEnd As Long, ByVal expectedText As String) As ContentControl
    Dim citation As ContentControl, keyed As ContentControl, exactKeyed As ContentControl
    Dim ranged As ContentControl, keyCount As Long, startMatches As Boolean
    Dim textMatches As Boolean, documentStart As Long
    documentStart = ActiveDocument.Content.Start
    For Each citation In ActiveDocument.ContentControls
        If Left$(citation.Tag, Len(CitationPrefix)) = CitationPrefix Then
            startMatches = (Abs((citation.Range.Start - documentStart) - relativeStart) <= 1 And _
                Abs((citation.Range.End - documentStart) - relativeEnd) <= 1)
            textMatches = (ComparableUsageText(citation.Range.Text) = ComparableUsageText(expectedText))
            If CitationKey(citation) = citationKey Then
                keyCount = keyCount + 1
                Set keyed = citation
                If startMatches And textMatches Then Set exactKeyed = citation
            End If
            If startMatches And textMatches Then Set ranged = citation
        End If
    Next citation
    If Not exactKeyed Is Nothing Then
        Set FindUsageCitation = exactKeyed
    ElseIf keyCount = 1 Then
        Set FindUsageCitation = keyed
    ElseIf Not ranged Is Nothing Then
        Set FindUsageCitation = ranged
    End If
End Function

Private Sub RemoveCitationVariableIfUnused(ByVal key As String)
    Dim citation As ContentControl
    If key = "" Then Exit Sub
    For Each citation In ActiveDocument.ContentControls
        If Left$(citation.Tag, Len(CitationPrefix)) = CitationPrefix Then
            If CitationKey(citation) = key Then Exit Sub
        End If
    Next citation
    On Error Resume Next
    ActiveDocument.Variables(CitationVariableName(key)).Delete
    On Error GoTo 0
End Sub

Private Function CitationUsagePayload() As String
    Dim output As String, citation As ContentControl, paragraphText As String
    Dim documentStart As Long, relativeStart As Long, relativeEnd As Long
    documentStart = ActiveDocument.Content.Start
    output = GetDocumentStyle()
    For Each citation In ActiveDocument.ContentControls
        If Left$(citation.Tag, Len(CitationPrefix)) = CitationPrefix Then
            relativeStart = citation.Range.Start - documentStart
            relativeEnd = citation.Range.End - documentStart
            paragraphText = citation.Range.Paragraphs(1).Range.Text
            output = output & vbLf & "U" & vbTab & _
                EncodeUsageField(CitationKey(citation)) & vbTab & _
                CStr(relativeStart) & vbTab & CStr(relativeEnd) & vbTab & _
                EncodeUsageField(citation.Range.Text) & vbTab & _
                EncodeUsageField(paragraphText) & vbTab & _
                EncodeUsageField(LoadCitationData(citation))
        End If
    Next citation
    CitationUsagePayload = output
End Function

Private Sub FocusUsageRange(ByVal response As String)
    Dim lines() As String, relativeStart As Long, relativeEnd As Long
    Dim expectedText As String, target As Range
    On Error GoTo FocusFailed
    lines = Split(Normalized(response), vbLf)
    If UBound(lines) < 3 Then Exit Sub
    relativeStart = CLng(lines(1))
    relativeEnd = CLng(lines(2))
    expectedText = lines(3)
    Set target = ActiveDocument.Range(ActiveDocument.Content.Start + relativeStart, _
        ActiveDocument.Content.Start + relativeEnd)
    If Trim$(target.Text) <> Trim$(expectedText) Then
        Application.StatusBar = "ResearchFlow: this citation changed after the usage scan. Close and reopen Citation Usage."
        Exit Sub
    End If
    target.Select
    Application.Activate
    Application.StatusBar = "ResearchFlow: selected the live citation. Return to Citation Usage when ready."
    Exit Sub
FocusFailed:
    Application.StatusBar = "ResearchFlow: Word could not select that live citation."
End Sub

Private Sub WaitForCitationUsage(ByVal sessionId As String)
    Dim started As Single, response As String
    Application.StatusBar = "ResearchFlow: Citation Usage is open. Use Go to citation to inspect the document."
    started = Timer
    Do While ElapsedSeconds(started) < 900
        DoEvents
        response = Normalized(RFRequest("GET", "/api/word/vba/usage/result/" & sessionId))
        If response = "" Or response = "CANCELLED" Then Exit Do
        If Left$(response, 6) = "RELINK" Or Left$(response, 7) = "REPLACE" Then
            ApplyUsageRelink response, sessionId
        ElseIf Left$(response, 5) = "FOCUS" Then
            FocusUsageRange response
        End If
        Sleep 500
    Loop
    Application.StatusBar = False
End Sub

Private Sub ApplyUsageRelink(ByVal response As String, ByVal sessionId As String)
    Dim lines() As String, occurrenceId As String, citationKey As String, citationData As String
    Dim relativeStart As Long, relativeEnd As Long, expectedText As String
    Dim citation As ContentControl, order As Object, rendered As String
    Dim oldText As String, oldTag As String, oldData As String, oldKey As String
    Dim tagChanged As Boolean
    On Error GoTo RelinkFailed
    lines = Split(Normalized(response), vbLf)
    If UBound(lines) >= 1 Then occurrenceId = lines(1)
    If UBound(lines) < 6 Then GoTo RelinkFailed
    occurrenceId = lines(1)
    citationKey = lines(2)
    relativeStart = CLng(lines(3))
    relativeEnd = CLng(lines(4))
    expectedText = DecodeUsageField(lines(5))
    citationData = DecodeUsageField(lines(6))
    If UBound(lines) >= 7 Then rendered = DecodeUsageField(lines(7))
    Set citation = FindUsageCitation(citationKey, relativeStart, relativeEnd, expectedText)
    If citation Is Nothing Then GoTo CitationNotFound
    Set order = DocumentCitationOrder()
    If rendered = "" Then rendered = RenderCitation(citationData, order)
    If rendered = "" Then GoTo RelinkFailed

    oldText = citation.Range.Text
    oldTag = citation.Tag
    oldKey = CitationKey(citation)
    oldData = LoadCitationData(citation)
    citation.LockContents = False
    citation.Range.Text = rendered
    citation.Tag = CitationPrefix & NewCitationKey()
    tagChanged = True
    citation.Title = "ResearchFlow Citation"
    citation.Appearance = wdContentControlBoundingBox
    SaveCitationData citation, citationData
    RemoveCitationVariableIfUnused oldKey
    RFRequest "POST", "/api/word/vba/usage/applied/" & sessionId & "/" & occurrenceId, "OK"
    Application.StatusBar = "ResearchFlow: this live citation was repaired and linked to this Library."
    Exit Sub

CitationNotFound:
    RFRequest "POST", "/api/word/vba/usage/applied/" & sessionId & "/" & occurrenceId, "ERROR"
    Application.StatusBar = "ResearchFlow: the citation moved or was removed; reopen Citation Usage."
    Exit Sub
RelinkFailed:
    On Error Resume Next
    If Not citation Is Nothing Then
        citation.LockContents = False
        If oldText <> "" Then citation.Range.Text = oldText
        If tagChanged Then citation.Tag = oldTag
        If oldData <> "" Then SaveCitationData citation, oldData
    End If
    If occurrenceId <> "" Then RFRequest "POST", "/api/word/vba/usage/applied/" & sessionId & "/" & occurrenceId, "ERROR"
    On Error GoTo 0
    Application.StatusBar = "ResearchFlow: this shared citation could not be relinked."
End Sub

Public Sub RFReviewCitationUsage(control As IRibbonControl)
    Dim sessionId As String, response As String, failureText As String
    If CitationCommandRunning Then
        If MsgBox("A ResearchFlow Word request is already running." & vbCrLf & vbCrLf & _
            "Cancel the active request?", vbQuestion + vbYesNo, "ResearchFlow") = vbYes Then
            RFRequest "POST", "/api/word/vba/usage/cancel-active", "RESET"
            RFRequest "POST", "/api/word/vba/conversion/cancel-active", "RESET"
            RFRequest "POST", "/api/word/vba/picker/cancel-active", "RESET"
        End If
        Exit Sub
    End If
    CitationCommandRunning = True
    On Error GoTo UsageFailed
    Application.StatusBar = "ResearchFlow: collecting live citation usages..."
    sessionId = RFRequest("POST", "/api/word/vba/usage/start", CitationUsagePayload())
    If sessionId = "NONE" Then
        MsgBox "This document has no live ResearchFlow citations yet.", _
            vbInformation, "ResearchFlow Citation Usage"
        sessionId = ""
        GoTo UsageDone
    End If
    If sessionId = "" Then GoTo UsageDone
    WaitForCitationUsage sessionId
    GoTo UsageDone

UsageFailed:
    failureText = Err.Description
    MsgBox "Word could not open Citation Usage." & vbCrLf & failureText, _
        vbExclamation, "ResearchFlow"
UsageDone:
    If sessionId <> "" Then
        On Error Resume Next
        response = RFRequest("POST", "/api/word/vba/usage/cancel/" & sessionId, "CLOSE")
        On Error GoTo 0
    End If
    CitationCommandRunning = False
    Application.StatusBar = False
End Sub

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
    RFRefresh control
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
    Dim data As String, output As String, i As Long, sourceId As String, identityKey As String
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
                    identityKey = CitationIdentityKey(fields)
                    If sourceId <> "" And Not seen.Exists(identityKey) Then
                        seen.Add identityKey, True
                        output = output & vbLf & sourceId & vbTab & vbTab & vbTab & vbTab & ItemField(fields, 4) & vbTab & ItemField(fields, 5)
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
    requested = InputBox("Choose Cite Them Right Harvard, Institution Harvard, Generic Harvard, APA 7th, IEEE, or MLA 9th:", "ResearchFlow Document Preferences", GetDocumentStyle())
    If requested = "" Then Exit Sub
    Select Case LCase$(Trim$(requested))
        Case "cite them right", "cite them right harvard", "ctr", "harvard": style = "Cite Them Right Harvard"
        Case "institution", "institution harvard", "institution-specific harvard": style = "Institution Harvard"
        Case "generic", "generic harvard": style = "Generic Harvard"
        Case "apa", "apa 7", "apa 7th": style = "APA 7th"
        Case "ieee": style = "IEEE"
        Case "mla", "mla 9", "mla 9th": style = "MLA 9th"
        Case Else
            MsgBox "Choose Cite Them Right Harvard, Institution Harvard, Generic Harvard, APA 7th, IEEE, or MLA 9th.", vbInformation, "ResearchFlow"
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
