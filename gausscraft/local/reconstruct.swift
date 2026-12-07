import Foundation
import RealityKit

func report(_ message: String) {
    FileHandle.standardOutput.write(Data((message + "\n").utf8))
}

@main
struct Reconstruct {
    static func main() async {
        guard PhotogrammetrySession.isSupported else {
            report("This Mac does not support RealityKit Object Capture.")
            exit(1)
        }
        guard CommandLine.arguments.count == 3 else { exit(2) }
        let input = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let output = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
        do {
            var config = PhotogrammetrySession.Configuration()
            config.sampleOrdering = .unordered
            let session = try PhotogrammetrySession(input: input, configuration: config)
            var requests: [PhotogrammetrySession.Request] = [.modelFile(url: output, detail: .medium)]
            if #available(macOS 14, *) { requests.append(.poses) }
            try session.process(requests: requests)
            for try await event in session.outputs {
                switch event {
                case .requestProgress(.modelFile, let progress):
                    report("progress \(Int(progress * 100))")
                case .requestComplete(_, let result):
                    guard #available(macOS 14, *), case .poses(let poses) = result else { continue }
                    var views = [[String: Any]]()
                    for (id, pose) in poses.posesBySample {
                        guard let url = poses.urlsBySample[id] else { continue }
                        let m = pose.transform.matrix
                        let columns = [m.columns.0, m.columns.1, m.columns.2, m.columns.3]
                        views.append(["file": url.lastPathComponent, "camera": columns.map { [$0.x, $0.y, $0.z, $0.w] }])
                    }
                    try JSONSerialization.data(withJSONObject: views).write(to: output.appendingPathComponent("cameras.json"))
                case .processingComplete:
                    return
                case .requestError(let request, let error):
                    if #available(macOS 14, *), case .poses = request { continue }
                    throw error
                case .processingCancelled:
                    exit(1)
                default:
                    continue
                }
            }
        } catch {
            report(error.localizedDescription)
            exit(1)
        }
    }
}
