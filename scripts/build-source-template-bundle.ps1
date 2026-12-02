$ErrorActionPreference = 'Stop'

$src = 'D:\Downloads\videosprint-final-stage-v1-main (1)\videosprint-final-stage-v1-main'
$dst = 'D:\Downloads\Vidpluse'
$esbuild = Join-Path $src 'node_modules\.bin\esbuild.cmd'
$alias = '--alias:@=' + (Join-Path $src 'src')
$logicEntry = Join-Path $dst 'scripts\template-bridge-logic.ts'
$logicOut = '--outfile=' + (Join-Path $dst 'src\engine\vendor\source-templates.cjs')
$entry = Join-Path $dst 'scripts\template-bridge-entry.tsx'
$bundleOut = '--outfile=' + (Join-Path $dst 'src\app\assets\js\source-template-gallery.bundle.js')

Write-Output 'Building exact source template logic (Node CJS)...'
& $esbuild $logicEntry --bundle --platform=node --format=cjs $logicOut $alias
if ($LASTEXITCODE -ne 0) { throw 'source logic build failed' }

Write-Output 'Generating renderer catalogue data...'
& node (Join-Path $dst 'scripts\generate-source-template-data.js')
if ($LASTEXITCODE -ne 0) { throw 'catalogue data generation failed' }

Write-Output 'Embedding compiled source stylesheet...'
$cssFile = Join-Path $src '.output\public\assets\styles-x4Fkb79o.css'
$css = Get-Content -Raw -LiteralPath $cssFile
$cssJson = ConvertTo-Json -InputObject $css -Compress
$stylesJs = Join-Path $dst 'src\app\assets\js\source-templates.styles.js'
Set-Content -LiteralPath $stylesJs -Value ('window.__VP_SOURCE_TEMPLATES_CSS__ = ' + $cssJson + ';' + [Environment]::NewLine) -Encoding utf8

Write-Output 'Building exact source TemplateGallery (browser IIFE)...'
& $esbuild $entry --bundle --format=iife --platform=browser --jsx=automatic $bundleOut $alias
if ($LASTEXITCODE -ne 0) { throw 'gallery bundle build failed' }

Write-Output 'Verifying generated artifacts...'
& node -e "const m=require('./src/engine/vendor/source-templates.cjs');console.log('LOGIC_TOTAL',m.TEMPLATE_TOTAL);const fs=require('fs');const s=fs.readFileSync('src/app/assets/js/source-templates.data.js','utf8');const d=JSON.parse(s.slice(s.indexOf('=')+1).replace(/;\s*$/,''));console.log('DATA_TOTAL',d.total,d.templates.length);"
if ($LASTEXITCODE -ne 0) { throw 'verification failed' }
Write-Output 'Source template bridge built successfully.'
