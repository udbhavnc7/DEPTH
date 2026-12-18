fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("fetch") => depth_operator::cmd_fetch(&args[1..]),
        Some("ingest") => depth_operator::cmd_ingest(&args[1..]),
        Some("build-dense") => depth_operator::cmd_build_dense(&args[1..]),
        Some("verify") => depth_operator::cmd_verify(&args[1..]),
        Some("eval") => depth_operator::cmd_eval(&args[1..]),
        _ => Err("Usage: depth-operator <fetch|ingest|build-dense|verify|eval> [options]".to_string()),
    };
    if let Err(err) = result {
        eprintln!("Error: {err}");
        std::process::exit(1);
    }
}
