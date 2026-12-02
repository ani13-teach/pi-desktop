import {readFile,writeFile} from 'node:fs/promises';
const source=await readFile(new URL('../lib/file-icon-name.ts',import.meta.url),'utf8');
const names=[...source.slice(source.indexOf('type CatppuccinIconName'),source.indexOf('export const EXTENSION_ICONS')).matchAll(/"([a-z_-]+)"/g)].map(match=>match[1]);
let out='use rune::Icon;\npub fn get(name:&str,dark:bool)->&\'static Icon{\nmatch (name,dark){\n';
for(const name of names)for(const[dark,theme]of[[false,'latte'],[true,'mocha']]){const svg=await readFile(new URL(`../public/icons/catppuccin/${theme}/${name}.svg`,import.meta.url),'utf8');const view=svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);if(!view||view[1]!==view[2])throw new Error(`Non-square file icon ${name}`);const body=svg.slice(svg.indexOf('>')+1,svg.lastIndexOf('</svg>')).trim();out+=`(${JSON.stringify(name)},${dark})=>{static ICON:Icon=Icon{name:${JSON.stringify('FILE_'+theme+'_'+name)},view:${Number(view[1]).toFixed(1)},body:r###"${body}"###};&ICON},\n`;}
out+='_=>get("_file",dark),}}\n';await writeFile(new URL('../native/resources/file-icons.rs',import.meta.url),out);
console.log(`Native file icons: ${names.length} × 2 themes`);
