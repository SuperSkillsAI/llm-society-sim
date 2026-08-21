#!/bin/bash
cd "$(dirname "$0")"
JAVA="../vendor/jdk-21.0.12+8/Contents/Home/bin/java"
exec "$JAVA" -Xms2G -Xmx4G -jar paper.jar nogui
