//
//  Language Reader — iOS and iPadOS shell.
//
//  The app is one screen: a web view on the shared reader (core/www, copied into the app as the
//  "www" folder). ReaderViewController gives the page what it cannot do alone.
//
//  Copyright (C) 2026 the Language Reader contributors.
//  This program is free software: you can redistribute it and/or modify it under the terms of the
//  GNU General Public License as published by the Free Software Foundation, either version 3 of
//  the License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
//

import SwiftUI

@main
struct LanguageReaderApp: App {
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            ReaderHost()
                .ignoresSafeArea()
                // "Open in Language Reader" from Files, Mail and other apps
                .onOpenURL { url in ReaderViewController.shared.receive(file: url) }
        }
        .onChange(of: scenePhase) { phase in
            if phase != .active { ReaderViewController.shared.pause() }
        }
    }
}

/// Puts the UIKit screen into the SwiftUI window.
struct ReaderHost: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> ReaderViewController {
        ReaderViewController.shared
    }

    func updateUIViewController(_ controller: ReaderViewController, context: Context) {}
}
