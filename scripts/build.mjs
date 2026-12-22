import { build } from "esbuild"
import { readFile,writeFile,mkdir,readdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const licensed = new Set()
for(const [outfile, contents] of Object.entries({
  'vendor/yaml.mjs':"export {parse,parseDocument} from 'yaml'",
  'web/zip.mjs':"export {zipSync,unzipSync,strToU8,strFromU8} from 'fflate'",
  'vendor/protocol.mjs': `
    export {Server} from '@modelcontextprotocol/sdk/server/index.js'
    export {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
    export {CallToolRequestSchema,ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js'
    export {default as Ajv} from 'ajv'
  `,
  'vendor/client.mjs': `
    export {Client} from '@modelcontextprotocol/sdk/client/index.js'
    export {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
  `
})){
  const browser = outfile.startsWith('web/')
  const result=await build({stdin:{contents,resolveDir:process.cwd()},format:'esm',platform:browser?'browser':'node',target:browser?'es2022':'node22',bundle:true,minify:true,metafile:true,banner:browser?{}:{js:"import {createRequire as _reqFx} from 'node:module';const require=_reqFx(import.meta.url);"},outfile})
  for(const file of Object.keys(result.metafile.inputs)){
    const root=file.match(/^(.*node_modules\/(?:@[^\/]+\/)?[^\/]+)/)?.[1]
    if(root) licensed.add(root)
  }
}
const notices=[]
for(const root of [...licensed].sort()){
  const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'))
  const file=(await readdir(root)).find(f=>/^licen[cs]e(?:\.\w+)?$/i.test(f))
  notices.push(pkg.name+' '+pkg.version+' ('+pkg.license+')\n'+ (file?await readFile(path.join(root,file),'utf8'):'https://www.npmjs.com/package/'+pkg.name))
}
await writeFile('vendor/NOTICES.txt',notices.join('\n\n---------------------\n\n'))
