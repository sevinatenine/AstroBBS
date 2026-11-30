# AstroBBS

![AstroBBS](./assets/AstroBBS.png)

AstroBBS is a Bulletin Board Server meant for chatting, sharing ideas and community. It is built in NodeJS and supports connection over Telnet and an HTTP server bridge. AstroBBS has a chat system with DM's and channels, mail, news, a MUD (Multi User Dungeon) and more! It has a built in web bridge that forwards Telnet traffic over WebSockets to a TCP server, letting you connect without installing or downloading any software.

## Why?

I made this project because I thought it would be a fun idea and I could learn more about TCP and Telnet. I originally wanted to make it work with a dial-up modem but I don't have a landline and I'm still working out a VOIP solution.

## Trying

You can try it with the HTTP bridge [here](https://astrobbs.simon312.hackclub.app) or telnet/ncat directly into my Hack Club Nest's IPv6 adress:
```bash
telnet 2a01:4f9:3080:3192::2144 2323
```

## Running yourself

Clone this repository then run:
```bash
npm install
node src/main.js
```

To run the web bridge, in a seperate terminal run:
```bash
cd web_bridge
node src/main.js
```