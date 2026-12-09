#!/bin/bash
cd "$(dirname "$0")/.."
export S=20 RX=1280 RY=720
OUT=$PWD/blend/seq
N=48 OUTDIR=$OUT/lobby ./bl/bin/python blend/lobby.py 2>&1 | grep -E "FRAME|Error"
N=48 OUTDIR=$OUT/office ./bl/bin/python blend/office.py 2>&1 | grep -E "FRAME|Error"
N=60 OUTDIR=$OUT/meeting ./bl/bin/python blend/meeting.py 2>&1 | grep -E "FRAME|Error"
N=48 MODE=window OUTDIR=$OUT/window ./bl/bin/python blend/office.py 2>&1 | grep -E "FRAME|Error"
echo ALLDONE
