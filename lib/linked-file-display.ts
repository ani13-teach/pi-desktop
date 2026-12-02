import {getFileDirectory,getFileName,normalizeFilePathSlashes} from "./file-paths";
export function linkedDirectory(path:string,isDir:boolean):string|null{const target=normalizeFilePathSlashes(path);return (isDir?target:getFileDirectory(target))||null;}
export function linkedDirectoryState(path:string,isDir:boolean,list:{path?:string;entries?:{name:string;isDir:boolean}[]}){
  const target=normalizeFilePathSlashes(path),parent=linkedDirectory(path,isDir)??"";
  const directory=normalizeFilePathSlashes(list.path??parent),entries=list.entries??[];
  const targetName=getFileName(target),match=entries.find(entry=>/^[a-zA-Z]:\//.test(target)?entry.name.toLowerCase()===targetName.toLowerCase():entry.name===targetName);
  const root=/^(?:[a-zA-Z]:\/?|\/|\/\/[^/]+\/[^/]+\/*)$/.test(directory);
  return {directory,address:directory,parentDirectory:root?"":getFileDirectory(directory),selectedName:!isDir&&match?match.name:null};
}
