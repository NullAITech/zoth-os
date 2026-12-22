import QtQuick
import QtMultimedia
import QtWebEngine

// Generated room loops, with the Three.js field over them once it is up.
// Only the active workstation/monitor runs video & WebGL; inactive monitors hold
// their last full-quality rendered frame at near-zero CPU/GPU cost.
Item {
    id: field

    property bool fieldUp: false
    property bool isActive: true
    property string mode: "comet"
    property real lastPtrX: -1
    property real lastPtrY: -1

    function plateFor(name) {
        return Qt.resolvedUrl("field/videos/" + name + ".mp4")
    }

    function setActive(active) {
        var want = Boolean(active)
        if (want === field.isActive) return
        field.isActive = want
        if (field.fieldUp) {
            fieldView.runJavaScript("window.zothSetActive && window.zothSetActive(" + (want ? "true" : "false") + ")")
            roomPlate.pause()
        } else {
            if (want) roomPlate.play()
            else roomPlate.pause()
        }
    }

    function sync(name) {
        if (!name) return
        field.mode = name
        var src = plateFor(name)
        if (roomPlate.source !== src) {
            roomPlate.source = src
            if (field.isActive && !field.fieldUp) roomPlate.play()
        }
        if (field.fieldUp) {
            fieldView.runJavaScript("window.zothSetMode(" + JSON.stringify(name) + ")")
            fieldView.runJavaScript("window.zothSetActive && window.zothSetActive(" + (field.isActive ? "true" : "false") + ")")
        }
    }

    function pointer(nx, ny) {
        if (!field.fieldUp || !field.isActive) return
        if (Math.abs(nx - field.lastPtrX) < 0.002 && Math.abs(ny - field.lastPtrY) < 0.002) return
        field.lastPtrX = nx
        field.lastPtrY = ny
        fieldView.runJavaScript("window.zothPointer(" + nx.toFixed(4) + "," + ny.toFixed(4) + ")")
    }

    WebEngineView {
        id: fieldView
        anchors.fill: parent
        z: 1
        backgroundColor: "#000000"
        url: Qt.resolvedUrl("field/index.html?mode=comet")
        settings.localContentCanAccessFileUrls: true
        settings.localContentCanAccessRemoteUrls: true
        settings.playbackRequiresUserGesture: false
        audioMuted: true

        onLoadingChanged: function (load) {
            if (load.status === WebEngineView.LoadSucceededStatus) {
                fieldView.runJavaScript("window.zothSetMode(" + JSON.stringify(field.mode) + ")")
                fieldView.runJavaScript("window.zothSetActive && window.zothSetActive(" + (field.isActive ? "true" : "false") + ")")
            } else if (load.status === WebEngineView.LoadFailedStatus) {
                field.fieldUp = false
            }
        }

        onRenderProcessTerminated: function () {
            field.fieldUp = false
        }
    }

    Video {
        id: roomPlate
        anchors.fill: parent
        z: 2
        visible: !field.fieldUp
        fillMode: VideoOutput.PreserveAspectCrop
        loops: MediaPlayer.Infinite
        muted: true
        volume: 0
        autoPlay: field.isActive
    }

    // The page sets its title after the first drawn frame. Until then the
    // Qt video stays up, so a blank web view never covers the room.
    // Stops polling once live so no idle timer ticks continuously.
    Timer {
        interval: 400
        running: !field.fieldUp
        repeat: true
        onTriggered: {
            var live = fieldView.title === "zoth-field-live"
            if (live === field.fieldUp) return
            field.fieldUp = live
            if (live) {
                roomPlate.pause()
                fieldView.runJavaScript("window.zothSetActive && window.zothSetActive(" + (field.isActive ? "true" : "false") + ")")
            } else if (field.isActive) {
                roomPlate.play()
            }
        }
    }

    Component.onCompleted: field.sync(field.mode)
}
