Feature: Map art that shows at once and fills in as it loads
  As a player opening the Art view
  I want to see where the photos will be at once, and the pictures as they arrive
  So that a gallery of thousands of pictures never leaves me waiting on an empty page

  # The view draws placeholder photos while its list of pictures loads, then
  # the photos a batch at a time (the next as the end of what is drawn comes
  # near), each a shimmering placeholder until its picture arrives
  # (map-art-batches-view.ts, ADR-049 section 10)

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art
  Scenario: Placeholders show while the pictures load, and each picture shows when it arrives
    Given players sent 3 pictures, one of them gone, and the map art is slow to arrive
    And the app is open
    When I open the Map Art page
    Then the page shows placeholder photos while it loads
    When the list of pictures arrives
    Then the page shows 3 photos, each a placeholder until its picture arrives
    When the pictures arrive
    Then the 2 pictures that came show, and the gone one stops waiting

  @map-art
  Scenario: Many pictures are drawn a batch at a time, the next when the end comes near
    Given players sent 300 pictures
    And the app is open
    When I open the Map Art page
    Then the page has drawn 120 photos
    When I scroll to the end of the photos
    Then the page has drawn 240 photos
    When I scroll to the end of the photos
    Then the page has drawn 300 photos

  @map-art @keyboard
  Scenario: Moving the focus to the last photo drawn draws the next ones
    Given players sent 300 pictures
    And the app is open
    When I open the Map Art page
    And I move the focus to the last photo drawn
    Then the page has drawn 240 photos
    When I press Tab
    Then the focus is on a photo

  @map-art @touch
  Scenario: On a phone the placeholders fill the rows like the photos, and scrolling draws more
    Given the screen is a phone's, 390 pixels wide
    And players sent 300 pictures, and the map art is slow to arrive
    And the app is open
    When I open the Map Art page
    Then the placeholder photos fill the width of the page
    When the list of pictures arrives
    And I scroll to the end of the photos
    Then the page has drawn 240 photos

  @map-art @touch
  Scenario: On a phone a gallery's bar is short, scrolls away with the search, and both come back when scrolling up a little
    Given the screen is a phone's, 390 pixels wide
    And players sent 300 pictures
    And the app is open
    When I open the Map Art page
    Then the gallery's filter reads "Shops", "Placed" and "All"
    When I scroll down the page
    Then the search and the gallery's bar are tucked away above the window
    When I scroll up a little
    Then the search shows at the window's top, the gallery's bar and the group titles under it
    And the search, the gallery's bar and the group title slide together
    When I scroll down the page
    Then the search and the gallery's bar are tucked away above the window
