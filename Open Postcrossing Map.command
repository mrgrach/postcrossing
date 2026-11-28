#!/bin/zsh
set -e
cd -- "${0:A:h}"
site="$PWD/dist"
if [[ ! -f "$site/index.html" ]]; then
  site="$HOME/Downloads/postcrossing-map 2/dist"
  print 'Using the September site build with current map data.'
fi
if [[ ! -f "$site/index.html" ]]; then
  print -u2 'No built map was found. Build the project or copy its dist folder here.'
  exit 1
fi

exec /usr/bin/ruby -rwebrick -e '
  site, data, map = ARGV
  server = WEBrick::HTTPServer.new(
    BindAddress: "127.0.0.1", Port: 4321, DocumentRoot: site
  )
  server.mount("/data", WEBrick::HTTPServlet::FileHandler, data)
  server.mount("/map", WEBrick::HTTPServlet::FileHandler, map)
  trap("INT") { server.shutdown }
  server.start do
    puts "Postcrossing map: http://127.0.0.1:4321/"
    system("/usr/bin/open", "http://127.0.0.1:4321/")
  end
' "$site" "$PWD/public/data" "$PWD/public/map"
