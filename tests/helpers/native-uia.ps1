param([int]$TargetPid)
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.Encoding]::UTF8
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$A=[System.Windows.Automation.AutomationElement]
function Root {
    if($command.windowTitle){
        $roots=$A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)
        foreach($candidate in $roots){try{if($candidate.Current.ProcessId -ne $TargetPid -or $candidate.Current.Name -ne $command.windowTitle){continue};if($null -ne $command.windowMaxWidth -and $candidate.Current.BoundingRectangle.Width -gt $command.windowMaxWidth){continue};return $candidate}catch{}}
        return $null
    }
    $process=Get-Process -Id $TargetPid
    if($process.MainWindowHandle -eq 0){return $null}
    return $A::FromHandle($process.MainWindowHandle)
}
function Find($command) {
    $root=Root
    if(!$root){return $null}
    $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
    foreach($element in $all){
        try{$current=$element.Current}catch{continue}
        $name=[string]$current.Name
        if($command.name -and $name -ne $command.name){continue}
        if($command.contains -and !$name.Contains($command.contains)){continue}
        if($command.absent -and @($command.absent | Where-Object {$name.Contains($_)}).Count -gt 0){continue}
        if($command.role -and $current.ControlType.ProgrammaticName -ne ('ControlType.'+$command.role)){continue}
        if($null -ne $command.enabled -and $current.IsEnabled -ne [bool]$command.enabled){continue}
        if($null -ne $command.minX -and $current.BoundingRectangle.Left -lt $command.minX){continue}
        if($null -ne $command.maxX -and $current.BoundingRectangle.Right -gt $command.maxX){continue}
        if($null -ne $command.maxHeight -and $current.BoundingRectangle.Height -gt $command.maxHeight){continue}
        if($command.action -eq "invoke" -and $current.IsOffscreen){continue}
        if($null -ne $command.expectedValue){
            try{$actual=$element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value}catch{continue}
            if($actual -ne $command.expectedValue){continue}
        }
        return $element
    }
    return $null
}
while($line=[Console]::ReadLine()){
    try {
        $command=$line | ConvertFrom-Json
        if($command.action -eq 'quit'){break}
        if($command.action -eq 'snapshot'){
            $items=@();$root=Root
            if($root){
                $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
                foreach($candidate in $all){
                    try{$current=$candidate.Current;$name=[string]$current.Name;$rect=$current.BoundingRectangle}catch{continue}
                    if($command.role -and $current.ControlType.ProgrammaticName -ne ('ControlType.'+$command.role)){continue}
                    if($command.pattern -and $name -notmatch $command.pattern){continue}
                    if($current.IsOffscreen -or $rect.Width -le 0 -or $rect.Height -le 0){continue}
                    if($command.bounds){$b=$command.bounds;if($rect.Bottom -le $b[1]+1 -or $rect.Top -ge $b[1]+$b[3]-1 -or $rect.Right -le $b[0] -or $rect.Left -ge $b[0]+$b[2]){continue}}
                    $items+=@{name=$name.Substring(0,[Math]::Min(180,$name.Length));role=$current.ControlType.ProgrammaticName;rect=@($rect.X,$rect.Y,$rect.Width,$rect.Height)}
                    if($items.Count -ge 40){break}
                }
            }
            @{ok=$true;items=@($items)} | ConvertTo-Json -Compress -Depth 6 | ForEach-Object {[Console]::WriteLine($_)}
            continue
        }
        $deadline=[DateTime]::UtcNow.AddSeconds(20)
        $element=$null
        while(!$element -and [DateTime]::UtcNow -lt $deadline){$element=Find $command;if(!$element){Start-Sleep -Milliseconds 80}}
        if(!$element){
            $root=Root;$sample=@()
            if($root){$all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition);$sample=@($all | Select-Object -First 12 | ForEach-Object {@{name=$_.Current.Name.Substring(0,[Math]::Min(160,$_.Current.Name.Length));role=$_.Current.ControlType.ProgrammaticName}})}
            throw ('UI control unavailable: '+$line+' '+($sample | ConvertTo-Json -Compress))
        }
        if($command.action -eq "invoke-parent"){
            $root=Root
            while($element -and $element -ne $root -and $element.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button){$element=[System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($element)}
            if(!$element -or $element -eq $root){throw "Actionable parent unavailable"}
        }
        $name=$element.Current.Name;$role=$element.Current.ControlType.ProgrammaticName;$rect=$element.Current.BoundingRectangle
        $value=$null
        try{$value=$element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value}catch{}
        if($command.action -eq 'visible-text'){
            $texts=@();$all=@($element)+@($element.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition));foreach($candidate in $all){$pattern=$null;if($candidate.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern,[ref]$pattern)){foreach($range in $pattern.GetVisibleRanges()){$text=$range.GetText(-1);if($text){$texts+=$text.Substring([Math]::Max(0,$text.Length-200))}}}};@{ok=$true;text=($texts -join "`n")} | ConvertTo-Json -Compress | ForEach-Object {[Console]::WriteLine($_)};continue
        } elseif($command.action -eq 'focus'){
            $element.SetFocus()
        } elseif($command.action -eq 'invoke' -or $command.action -eq 'invoke-parent'){
            $pattern=$null
            if($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){$pattern.Invoke()}
            elseif($element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$pattern)){if($pattern.Current.ExpandCollapseState -eq [System.Windows.Automation.ExpandCollapseState]::Expanded){$pattern.Collapse()}else{$pattern.Expand()}}
            elseif($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)){$pattern.Select()}
            elseif($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern,[ref]$pattern)){$pattern.Toggle()}
            else{throw "Invoke, expand/collapse or select action unavailable"}
        } elseif($command.action -eq 'value'){
            $pattern=$element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            $pattern.SetValue([string]$command.value)
        } elseif($command.action -eq 'scroll'){
            $pattern=$null;$scroll=$element
            while($scroll -and !$scroll.TryGetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern,[ref]$pattern)){$scroll=[System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($scroll)}
            if(!$pattern){throw "Scrollable ancestor unavailable"}
            $x=-1.0;$y=-1.0
            if($pattern.Current.HorizontallyScrollable){$x=100.0}
            if($pattern.Current.VerticallyScrollable){$y=100.0}
            $pattern.SetScrollPercent($x,$y)
        }
        @{ok=$true;name=$name;role=$role;value=$value;rect=@($rect.X,$rect.Y,$rect.Width,$rect.Height)} | ConvertTo-Json -Compress -Depth 5 | ForEach-Object {[Console]::WriteLine($_)}
    } catch {
        @{ok=$false;error=$_.Exception.Message;location=$_.ScriptStackTrace} | ConvertTo-Json -Compress | ForEach-Object {[Console]::WriteLine($_)}
    }
}
