import type {BashExecutionMessage,ToolCallContent,ToolResultMessage} from "./types";

export function bashExecutionTools(message:BashExecutionMessage,fullOutput?:string|null):{block:ToolCallContent;result?:ToolResultMessage}{
  const pending=!message.output&&message.exitCode===undefined&&!message.cancelled;
  const toolName=message.excludeFromContext?"bash (local)":"bash";
  const block:ToolCallContent={type:"toolCall",toolCallId:`bash-${message.timestamp??""}`,toolName,input:{command:message.command}};
  const output=fullOutput??message.output;
  return {block,...(!pending?{result:{role:"toolResult",toolCallId:block.toolCallId,toolName,content:output?[{type:"text",text:output}]:[],isError:!!message.cancelled||(message.exitCode!==undefined&&message.exitCode!==0),timestamp:message.timestamp} as ToolResultMessage}:{})};
}
