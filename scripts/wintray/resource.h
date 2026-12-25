// ID ресурсов для tray.rc и C++ (общий заголовок).
#pragma once

#define IDI_APP 101
#define IDI_TRAY_NEUTRAL 102
#define IDI_TRAY_RUNNING 103
#define IDI_TRAY_STOPPED 104
#define IDI_TRAY_DEGRADED 105
#define IDI_TRAY_ERROR 106

// Диалог «Данные первого входа» (этап 4).
#define IDD_FIRST_RUN 201
#define IDC_FR_INTRO 2001
#define IDC_FR_LOGIN_LABEL 2002
#define IDC_FR_LOGIN 2003
#define IDC_FR_PASSWORD_LABEL 2004
#define IDC_FR_PASSWORD 2005
#define IDC_FR_COPY 2006
#define IDC_FR_OPEN 2007
#define IDC_FR_AUTOSTART 2008
#define IDC_FR_CLOSE 2009
#define IDC_FR_STATUS 2010

// Окно параметров (этап 7).
#define IDD_SETTINGS 202
#define IDC_SET_AUTOSTART 3001
#define IDC_SET_PORT_GROUP 3002
#define IDC_SET_PORT_AUTO 3003
#define IDC_SET_PORT_FIXED 3004
#define IDC_SET_PORT_EDIT 3005
#define IDC_SET_CURRENT 3006
#define IDC_SET_DATA_LABEL 3007
#define IDC_SET_DATA_DIR 3008
#define IDC_SET_BACKUP_LABEL 3009
#define IDC_SET_BACKUP_DIR 3010
#define IDC_SET_MOVE 3011
#define IDC_SET_OPEN_DATA 3012
#define IDC_SET_OPEN_BACKUP 3013
#define IDC_SET_LAN 3014
#define IDC_SET_STATUS 3015
#define IDC_SET_APPLY 3016
#define IDC_SET_CLOSE 3017

// Диалог хода долгой операции (backup/restore).
#define IDD_PROGRESS 203
#define IDC_PROGRESS_TEXT 3101
#define IDC_PROGRESS_CLOSE 3102
